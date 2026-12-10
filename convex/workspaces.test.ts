/// <reference types="vite/client" />
import { describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { access, workspace } from "./access";
import { memberOf } from "./guard";
import { rateLimiter } from "./limits";
import { setup, signUp } from "./test.setup";

describe("workspaces", () => {
  test("create makes the caller owner and admin", async () => {
    const t = setup();
    const a = await signUp(t);
    const id = await a.as.mutation(api.workspaces.create, {});
    const row = await t.run((ctx) => ctx.db.get("workspaces", id));
    expect(row?.owner).toBe(a.id);
    expect(row?.name).toMatch(/^[A-Z][a-z]+ workspace$/);
    const perms = await a.as.run((ctx) =>
      access.permissions(ctx, workspace(id)),
    );
    expect(perms).toMatchObject({ role: "admin", isOwner: true });
  });

  test("create needs a signed-in person", async () => {
    const t = setup();
    await expect(t.mutation(api.workspaces.create, {})).rejects.toMatchObject({
      data: { code: "UNAUTHENTICATED" },
    });
  });

  test("the fourth workspace is refused with CAP_WORKSPACES and spends no daily budget", async () => {
    const t = setup();
    const a = await signUp(t);
    for (let i = 0; i < 3; i++) await a.as.mutation(api.workspaces.create, {});
    await expect(
      a.as.mutation(api.workspaces.create, {}),
    ).rejects.toMatchObject({ data: { code: "CAP_WORKSPACES" } });
    // Exactly three of the 500 daily creations were spent.
    const fits = await t.run((ctx) =>
      rateLimiter.check(ctx, "workspacesDaily", { count: 497 }),
    );
    const over = await t.run((ctx) =>
      rateLimiter.check(ctx, "workspacesDaily", { count: 498 }),
    );
    expect(fits.ok).toBe(true);
    expect(over.ok).toBe(false);
  });

  test("mine lists only the caller's workspaces", async () => {
    const t = setup();
    const a = await signUp(t);
    const b = await signUp(t);
    const idA = await a.as.mutation(api.workspaces.create, {});
    const idB = await b.as.mutation(api.workspaces.create, {});
    const mineA = await a.as.query(api.workspaces.mine, {});
    const mineB = await b.as.query(api.workspaces.mine, {});
    expect(mineA.map((w) => w.workspaceId)).toEqual([idA]);
    expect(mineB.map((w) => w.workspaceId)).toEqual([idB]);
    expect(mineA[0]).toMatchObject({
      role: "admin",
      isOwner: true,
      via: "membership",
    });
    expect(await t.query(api.workspaces.mine, {})).toEqual([]);
  });

  test("mine adds grant-only access through myGrants", async () => {
    const t = setup();
    const a = await signUp(t);
    const b = await signUp(t);
    const id = await a.as.mutation(api.workspaces.create, {});
    await t.run(async (ctx) => {
      await access
        .asSystem("test", "open a grant")
        .openGrant(ctx, workspace(id), {
          subject: b.id,
          role: "admin",
          kind: "temporary",
          durationMs: 60_000,
        });
    });
    const mine = await b.as.query(api.workspaces.mine, {});
    expect(mine).toHaveLength(1);
    expect(mine[0]).toMatchObject({ workspaceId: id, via: "grant" });
  });

  test("mine drops a grant-only workspace once the grant closes", async () => {
    const t = setup();
    const a = await signUp(t);
    const b = await signUp(t);
    const id = await a.as.mutation(api.workspaces.create, {});
    const system = access.asSystem("test", "open and close a grant");
    const grantId = await t.run((ctx) =>
      system.openGrant(ctx, workspace(id), {
        subject: b.id,
        role: "admin",
        kind: "temporary",
        durationMs: 60_000,
      }),
    );
    expect(await b.as.query(api.workspaces.mine, {})).toHaveLength(1);
    await t.run((ctx) => system.closeGrant(ctx, workspace(id), grantId));
    expect(await b.as.query(api.workspaces.mine, {})).toEqual([]);
  });

  test("a non-owner admin can't remove a workspace", async () => {
    const t = setup();
    const a = await signUp(t);
    const b = await signUp(t);
    const id = await a.as.mutation(api.workspaces.create, {});
    await t.run((ctx) =>
      access
        .asSystem("test", "make B an admin")
        .assign(ctx, workspace(id), b.id, "admin"),
    );
    await expect(
      b.as.mutation(api.workspaces.remove, { workspaceId: id }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
    expect(await t.run((ctx) => ctx.db.get("workspaces", id))).not.toBeNull();
  });

  test("remove deletes the cards, the row and the scope, grants included", async () => {
    const t = setup();
    const a = await signUp(t);
    const b = await signUp(t);
    const id = await a.as.mutation(api.workspaces.create, {});
    const other = await a.as.mutation(api.workspaces.create, {});
    await t.run(async (ctx) => {
      for (const w of [id, other]) {
        await ctx.db.insert("cards", {
          workspaceId: w,
          label: 1,
          author: a.id,
        });
        await access
          .asSystem("test", "open a grant")
          .openGrant(ctx, workspace(w), {
            subject: b.id,
            role: "admin",
            kind: "temporary",
            durationMs: 60_000,
          });
      }
    });
    vi.useFakeTimers();
    try {
      await a.as.mutation(api.workspaces.remove, { workspaceId: id });
      await t.finishAllScheduledFunctions(vi.runAllTimers);
    } finally {
      vi.useRealTimers();
    }
    const left = await t.run(async (ctx) => ({
      row: await ctx.db.get("workspaces", id),
      cards: await ctx.db
        .query("cards")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", id))
        .collect(),
      otherCards: await ctx.db
        .query("cards")
        .withIndex("by_workspace", (q) => q.eq("workspaceId", other))
        .collect(),
    }));
    expect(left.row).toBeNull();
    expect(left.cards).toEqual([]);
    expect(left.otherCards).toHaveLength(1);
    const scopes = await a.as.run((ctx) => access.myScopes(ctx, "workspace"));
    expect(scopes.map((s) => s.scopeId)).toEqual([other]);
    const grants = await b.as.run((ctx) => access.myGrants(ctx, "workspace"));
    expect(grants.map((g) => g.scopeId)).toEqual([other]);
  });

  test("remove refuses an id that is not a workspace of the caller", async () => {
    const t = setup();
    const a = await signUp(t);
    const b = await signUp(t);
    const id = await b.as.mutation(api.workspaces.create, {});
    await expect(
      a.as.mutation(api.workspaces.remove, { workspaceId: id }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
    expect(await t.run((ctx) => ctx.db.get("workspaces", id))).not.toBeNull();
  });

  test("writes limit refuses the 16th rapid write", async () => {
    const t = setup();
    const a = await signUp(t);
    vi.useFakeTimers();
    try {
      const ids: Id<"workspaces">[] = [];
      for (let i = 0; i < 7; i++) {
        ids.push(await a.as.mutation(api.workspaces.create, {}));
        await a.as.mutation(api.workspaces.remove, { workspaceId: ids[i] });
      }
      // 14 writes so far; the 15th passes, the 16th is refused.
      await a.as.mutation(api.workspaces.create, {});
      await expect(
        a.as.mutation(api.workspaces.create, {}),
      ).rejects.toMatchObject({ data: { code: "TOO_FAST" } });
      // The refused create spent no daily budget: 8 of the 500 were used.
      const fits = await t.run((ctx) =>
        rateLimiter.check(ctx, "workspacesDaily", { count: 492 }),
      );
      const over = await t.run((ctx) =>
        rateLimiter.check(ctx, "workspacesDaily", { count: 493 }),
      );
      expect(fits.ok).toBe(true);
      expect(over.ok).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  test("memberOf accepts members and refuses everyone else", async () => {
    const t = setup();
    const a = await signUp(t);
    const b = await signUp(t);
    const id = await a.as.mutation(api.workspaces.create, {});
    await expect(
      a.as.run((ctx) => memberOf(ctx, id, b.id)),
    ).rejects.toMatchObject({ data: { code: "INVALID" } });
    await t.run((ctx) =>
      access
        .asSystem("test", "make B a viewer")
        .assign(ctx, workspace(id), b.id, "viewer"),
    );
    await a.as.run((ctx) => memberOf(ctx, id, b.id));
  });
});

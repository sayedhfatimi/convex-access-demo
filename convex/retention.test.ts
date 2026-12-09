/// <reference types="vite/client" />
import { afterEach, describe, expect, test, vi } from "vitest";
import { api, components, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { access, workspace } from "./access";
import { rateLimiter } from "./limits";
import { MAX_ROUNDS, RETENTION_MS } from "./retention";
import { type Demo, setup, signUp } from "./test.setup";

afterEach(() => {
  vi.useRealTimers();
});

const age = (t: Demo, id: Id<"users">, ms: number) =>
  t.run((ctx) => ctx.db.patch("users", id, { createdAt: Date.now() - ms }));

const all = { numItems: 100, cursor: null };

async function invite(
  owner: Awaited<ReturnType<typeof signUp>>,
  guest: Awaited<ReturnType<typeof signUp>>,
  ws: Id<"workspaces">,
  role: "viewer" | "editor" | "admin" = "viewer",
) {
  const { token } = await owner.as.mutation(api.invitations.create, {
    workspaceId: ws,
    role,
  });
  await guest.as.mutation(api.invitations.accept, { token });
}

const exists = (t: Demo, id: Id<"workspaces"> | Id<"users">) =>
  t.run(async (ctx) => {
    const table = ctx.db.normalizeId("users", id) ? "users" : "workspaces";
    return (await ctx.db.get(table, id as never)) !== null;
  });

const sessions = (t: Demo, id: Id<"users">) =>
  t.run((ctx) =>
    ctx.runQuery(components.auth.public.listSessions, { userId: id }),
  );

const username = (t: Demo, id: Id<"users">) =>
  t.run((ctx) =>
    ctx.runQuery(components.authUsername.public.getUsername, { userId: id }),
  );

describe("retention", () => {
  test("a 25-hour-old person is erased with their workspaces, memberships, grants, invitations, username and sessions", async () => {
    const t = setup();
    const a = await signUp(t); // will be erased
    const b = await signUp(t);
    const c = await signUp(t);
    const own = await a.as.mutation(api.workspaces.create, {});
    await a.as.mutation(api.cards.add, { workspaceId: own, label: 0 });
    await invite(a, b, own, "viewer");
    await a.as.mutation(api.grants.open, {
      workspaceId: own,
      person: b.id,
      durationMs: 60_000,
      reasonIndex: 0,
    });
    // a pending invitation of a's workspace, and a's own membership of c's
    await a.as.mutation(api.invitations.create, {
      workspaceId: own,
      role: "editor",
    });
    const theirs = await c.as.mutation(api.workspaces.create, {});
    await invite(c, a, theirs, "editor");

    // Invitations and grants of the workspace, read from the component.
    const residue = () =>
      t.run(async (ctx) => {
        const scope = {
          kind: "workspace",
          scopeId: own,
          view: "admin",
        } as const;
        const invitations = await ctx.runQuery(
          components.access.invitations.list,
          scope,
        );
        const grants = await ctx
          .runQuery(components.access.grants.list, {
            ...scope,
            includeClosed: true,
          })
          .catch(() => []); // the scope itself is gone
        return { invitations: invitations.length, grants: grants.length };
      });
    expect(await username(t, a.id)).not.toBeNull();
    expect((await sessions(t, a.id)).length).toBeGreaterThan(0);
    expect(await residue()).toEqual({ invitations: 2, grants: 1 });
    const writes = (id: Id<"users">) =>
      t.run(async (ctx) => {
        const { value } = await rateLimiter.getValue(ctx, "writes", {
          key: id,
        });
        return value;
      });
    const full = await writes(c.id); // c has written once: nearly full
    expect(await writes(a.id)).toBeLessThan(full - 2);

    await age(t, a.id, RETENTION_MS + 60 * 60 * 1000);
    vi.useFakeTimers();
    await t.mutation(internal.retention.run, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    expect(await exists(t, a.id)).toBe(false);
    expect(await exists(t, own)).toBe(false);
    expect(await username(t, a.id)).toBeNull();
    expect(await sessions(t, a.id)).toHaveLength(0);
    // the person's write-limit row is gone: a fresh key reads full
    expect(await writes(a.id)).toBeGreaterThan(full);
    const rows = await t.run(async (ctx) => ({
      cards: await ctx.db.query("cards").collect(),
      joined: await ctx.db.query("joined").collect(),
    }));
    expect(rows.cards).toHaveLength(0);
    // a's own rows and the deleted workspace's rows are gone, and so are
    // c's (nobody joined c's workspace but a)
    expect(rows.joined).toHaveLength(0);
    // b lost the membership and the grant with the workspace
    const mine = await b.as.query(api.workspaces.mine, {});
    expect(mine).toHaveLength(0);
    // a is no longer a member of c's workspace
    const members = await c.as.query(api.members.list, {
      workspaceId: theirs,
      paginationOpts: all,
    });
    expect(members.page.map((m) => m.person)).toEqual([c.id]);
    // accepted and open invitations, grants of the erased scope are gone
    const left = await residue();
    expect(left).toEqual({ invitations: 0, grants: 0 });
  });

  test("a 23-hour-old person is untouched", async () => {
    const t = setup();
    const a = await signUp(t);
    const ws = await a.as.mutation(api.workspaces.create, {});
    await age(t, a.id, RETENTION_MS - 60 * 60 * 1000);
    await t.mutation(internal.retention.run, {});
    await t.finishInProgressScheduledFunctions();
    expect(await exists(t, a.id)).toBe(true);
    expect(await exists(t, ws)).toBe(true);
    expect(await username(t, a.id)).not.toBeNull();
    expect((await sessions(t, a.id)).length).toBeGreaterThan(0);
    const perms = await a.as.run((ctx) =>
      access.permissions(ctx, workspace(ws)),
    );
    expect(perms).toMatchObject({ role: "admin", isOwner: true });
  });

  test("a member of an erased owner's workspace keeps their account but loses the membership", async () => {
    const t = setup();
    const a = await signUp(t);
    const b = await signUp(t);
    const ws = await a.as.mutation(api.workspaces.create, {});
    await invite(a, b, ws, "editor");
    expect(await b.as.query(api.workspaces.mine, {})).toHaveLength(1);
    await age(t, a.id, RETENTION_MS + 1000);
    vi.useFakeTimers();
    await t.mutation(internal.retention.run, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await exists(t, b.id)).toBe(true);
    expect(await username(t, b.id)).not.toBeNull();
    expect((await sessions(t, b.id)).length).toBeGreaterThan(0);
    expect(await b.as.query(api.workspaces.mine, {})).toHaveLength(0);
  });

  test("audit entries older than 24 hours are purged", async () => {
    vi.useFakeTimers();
    const t = setup();
    const a = await signUp(t);
    const ws = await a.as.mutation(api.workspaces.create, {});
    const before = await a.as.query(api.audit.list, {
      workspaceId: ws,
      paginationOpts: all,
    });
    expect(before.page.length).toBeGreaterThan(0);
    vi.setSystemTime(Date.now() + RETENTION_MS + 60 * 60 * 1000);
    await age(t, a.id, 0); // keep the person fresh; only the trail is old
    await t.mutation(internal.retention.purge, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const after = await a.as.query(api.audit.list, {
      workspaceId: ws,
      paginationOpts: all,
    });
    expect(after.page).toHaveLength(0);
  });

  test("a run stops at MAX_ROUNDS when work never runs out", async () => {
    const t = setup();
    const extra = 10;
    await t.run(async (ctx) => {
      for (let i = 0; i < MAX_ROUNDS + extra; i++) {
        await ctx.db.insert("users", {
          name: `Old person ${i}`,
          createdAt: Date.now() - RETENTION_MS - 1000 - i,
        });
      }
    });
    vi.useFakeTimers();
    await t.mutation(internal.retention.run, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const left = await t.run((ctx) => ctx.db.query("users").collect());
    // one person per round, rounds 0..MAX_ROUNDS-1
    expect(left).toHaveLength(extra);
    const runs = await t.run((ctx) =>
      ctx.db.system.query("_scheduled_functions").collect(),
    );
    // rounds 1..MAX_ROUNDS were scheduled; round MAX_ROUNDS did nothing
    const rounds = runs
      .filter((r) => r.name.includes("retention"))
      .map((r) => (r.args[0] as { round: number }).round);
    expect(Math.max(...rounds)).toBe(MAX_ROUNDS);
    expect(rounds).toHaveLength(MAX_ROUNDS);
  });

  test("a person whose erasure throws doesn't block a younger one", async () => {
    vi.useFakeTimers();
    const t = setup();
    const stuck = await signUp(t);
    const young = await signUp(t);
    const fresh = await signUp(t);
    const ws = await stuck.as.mutation(api.workspaces.create, {});
    // The window of workspaces.remove: the row is gone, the scope is not, so
    // the component still has `stuck` as an owner and redactSubject refuses.
    await t.run((ctx) => ctx.db.delete("workspaces", ws));
    vi.setSystemTime(Date.now() + RETENTION_MS + 60 * 60 * 1000);
    await age(t, stuck.id, RETENTION_MS + 2 * 60 * 60 * 1000);
    await age(t, young.id, RETENTION_MS + 60 * 60 * 1000);
    await age(t, fresh.id, 0);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await t.mutation(internal.retention.run, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(`skipped person ${stuck.id}`),
    );
    warn.mockRestore();
    expect(await exists(t, young.id)).toBe(false);
    expect(await exists(t, stuck.id)).toBe(true);
    expect(await exists(t, fresh.id)).toBe(true);
  });

  test("two due people with the same createdAt: the second is erased though the first throws", async () => {
    vi.useFakeTimers();
    const t = setup();
    const stuck = await signUp(t);
    const other = await signUp(t);
    const ws = await stuck.as.mutation(api.workspaces.create, {});
    await t.run((ctx) => ctx.db.delete("workspaces", ws));
    const same = Date.now() - RETENTION_MS - 60 * 60 * 1000;
    await t.run(async (ctx) => {
      await ctx.db.patch("users", stuck.id, { createdAt: same });
      await ctx.db.patch("users", other.id, { createdAt: same });
    });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await t.mutation(internal.retention.run, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    warn.mockRestore();
    expect(await exists(t, stuck.id)).toBe(true);
    expect(await exists(t, other.id)).toBe(false);
  });

  test("the audit purge chain stops at MAX_ROUNDS", async () => {
    vi.useFakeTimers();
    const t = setup();
    const a = await signUp(t);
    await a.as.mutation(api.workspaces.create, {});
    vi.setSystemTime(Date.now() + RETENTION_MS + 60 * 60 * 1000);
    await t.mutation(internal.retention.purge, { round: MAX_ROUNDS });
    const runs = await t.run((ctx) =>
      ctx.db.system.query("_scheduled_functions").collect(),
    );
    expect(runs.filter((r) => r.name.includes("retention"))).toHaveLength(0);
  });
});

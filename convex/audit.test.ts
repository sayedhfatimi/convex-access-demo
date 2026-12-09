/// <reference types="vite/client" />
import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { setup, signUp } from "./test.setup";

afterEach(() => {
  vi.useRealTimers();
});

const all = { numItems: 100, cursor: null };

async function names(t: ReturnType<typeof setup>, ...ids: string[]) {
  return await t.run(async (ctx) => {
    const out: Record<string, string> = {};
    for (const id of ids) {
      const uid = ctx.db.normalizeId("users", id);
      out[id] = (uid && (await ctx.db.get("users", uid)))?.name ?? "?";
    }
    return out;
  });
}

describe("audit", () => {
  test("every change in Tasks 3 to 6 writes one entry with the right actor", async () => {
    const t = setup();
    const a = await signUp(t);
    const b = await signUp(t);
    const ws = await a.as.mutation(api.workspaces.create, {});
    const { token } = await a.as.mutation(api.invitations.create, {
      workspaceId: ws,
      role: "viewer",
    });
    await b.as.mutation(api.invitations.accept, { token });
    await a.as.mutation(api.members.assign, {
      workspaceId: ws,
      person: b.id,
      role: "editor",
    });
    await a.as.mutation(api.members.suspend, { workspaceId: ws, person: b.id });
    await a.as.mutation(api.members.resume, { workspaceId: ws, person: b.id });
    const grantId = await a.as.mutation(api.grants.open, {
      workspaceId: ws,
      person: b.id,
      durationMs: 60_000,
      reasonIndex: 0,
    });
    await b.as.mutation(api.grants.close, { workspaceId: ws, grantId });
    const second = await a.as.mutation(api.invitations.create, {
      workspaceId: ws,
      role: "viewer",
    });
    await a.as.mutation(api.invitations.revoke, {
      workspaceId: ws,
      invitationId: second.invitationId,
    });
    await a.as.mutation(api.members.transfer, { workspaceId: ws, to: b.id });
    await a.as.mutation(api.members.leave, { workspaceId: ws });

    const trail = await b.as.query(api.audit.list, {
      workspaceId: ws,
      paginationOpts: all,
    });
    // Oldest first, to read as a story.
    const entries = [...trail.page].reverse();
    const n = await names(t, a.id, b.id);
    const A = n[a.id];
    const B = n[b.id];
    expect(entries.map((e) => [e.action, e.actor])).toEqual([
      ["scope.created", A],
      ["invitation.created", A],
      ["invitation.accepted", B],
      // Accepting also assigns the membership, as the accepter.
      ["member.assigned", B],
      ["member.roleChanged", A],
      ["member.suspended", A],
      ["member.resumed", A],
      ["grant.opened", A],
      ["grant.closed", B],
      ["invitation.created", A],
      ["invitation.revoked", A],
      ["owner.transferred", A],
      ["member.left", A],
    ]);
    expect(entries.find((e) => e.action === "grant.opened")).toMatchObject({
      target: B,
      role: "admin",
      grantId,
    });
  });

  test("a viewer can't read the trail", async () => {
    const t = setup();
    const a = await signUp(t);
    const b = await signUp(t);
    const ws = await a.as.mutation(api.workspaces.create, {});
    const { token } = await a.as.mutation(api.invitations.create, {
      workspaceId: ws,
      role: "viewer",
    });
    await b.as.mutation(api.invitations.accept, { token });
    await expect(
      b.as.query(api.audit.list, { workspaceId: ws, paginationOpts: all }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
  });

  test("an expired grant shows system: expiry", async () => {
    vi.useFakeTimers();
    const t = setup();
    const a = await signUp(t);
    const b = await signUp(t);
    const ws = await a.as.mutation(api.workspaces.create, {});
    const { token } = await a.as.mutation(api.invitations.create, {
      workspaceId: ws,
      role: "viewer",
    });
    await b.as.mutation(api.invitations.accept, { token });
    await a.as.mutation(api.grants.open, {
      workspaceId: ws,
      person: b.id,
      durationMs: 60_000,
      reasonIndex: 2,
    });
    vi.advanceTimersByTime(60_001);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const trail = await a.as.query(api.audit.list, {
      workspaceId: ws,
      paginationOpts: all,
    });
    expect(trail.page[0]).toMatchObject({
      action: "grant.expired",
      actor: "system: expiry",
    });
  });

  test("a page is bounded by paginationOpts", async () => {
    const t = setup();
    const a = await signUp(t);
    const ws = await a.as.mutation(api.workspaces.create, {});
    for (let i = 0; i < 3; i++) {
      await a.as.mutation(api.invitations.create, {
        workspaceId: ws,
        role: "viewer",
      });
    }
    const first = await a.as.query(api.audit.list, {
      workspaceId: ws,
      paginationOpts: { numItems: 2, cursor: null },
    });
    expect(first.page).toHaveLength(2);
    expect(first.isDone).toBe(false);
    const rest = await a.as.query(api.audit.list, {
      workspaceId: ws,
      paginationOpts: { numItems: 10, cursor: first.continueCursor },
    });
    expect(rest.page).toHaveLength(2);
  });
});

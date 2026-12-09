/// <reference types="vite/client" />
import { describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { setup, signUp } from "./test.setup";

async function fixture() {
  const t = setup();
  const a = await signUp(t);
  const b = await signUp(t);
  const ws = await a.as.mutation(api.workspaces.create, {});
  return { t, a, b, ws };
}

const page = { numItems: 10, cursor: null };

describe("invitations", () => {
  test("invite, peek and accept makes a member with the invited role", async () => {
    const { t, a, b, ws } = await fixture();
    const { token, invitationId } = await a.as.mutation(
      api.invitations.create,
      { workspaceId: ws, role: "editor" },
    );
    expect(token.length).toBeGreaterThanOrEqual(32);
    expect(invitationId).toBeTruthy();

    const peeked = await b.as.query(api.invitations.peek, { token });
    expect(peeked).toMatchObject({
      workspaceName: expect.stringMatching(/^[A-Z][a-z]+ workspace$/),
      role: "editor",
      hasGrant: false,
      state: "pending",
    });
    expect(peeked?.expiresAt).toBeGreaterThan(Date.now());

    const result = await b.as.mutation(api.invitations.accept, { token });
    expect(result).toEqual({ workspaceId: ws, outcome: "membership" });
    expect(
      await b.as.query(api.members.permissions, { workspaceId: ws }),
    ).toMatchObject({ role: "editor", via: "membership" });
    const joined = await t.run((ctx) =>
      ctx.db
        .query("joined")
        .withIndex("by_person", (q) => q.eq("person", b.id))
        .collect(),
    );
    expect(joined.map((j) => j.workspaceId)).toEqual([ws]);
    expect((await b.as.query(api.invitations.peek, { token }))?.state).toBe(
      "accepted",
    );
  });

  test("the token is never stored by the demo", async () => {
    const { t, a, ws } = await fixture();
    const { token } = await a.as.mutation(api.invitations.create, {
      workspaceId: ws,
      role: "viewer",
    });
    const list = await a.as.query(api.invitations.list, { workspaceId: ws });
    expect(JSON.stringify(list)).not.toContain(token);
    const tables = await t.run(async (ctx) =>
      JSON.stringify([
        await ctx.db.query("workspaces").collect(),
        await ctx.db.query("joined").collect(),
      ]),
    );
    expect(tables).not.toContain(token);
  });

  test("peek of an unknown token is null", async () => {
    const { b } = await fixture();
    expect(
      await b.as.query(api.invitations.peek, { token: "not-a-real-token" }),
    ).toBeNull();
  });

  test("the inviter can't accept their own invitation", async () => {
    const { t, a, ws } = await fixture();
    const { token } = await a.as.mutation(api.invitations.create, {
      workspaceId: ws,
      role: "viewer",
    });
    await expect(
      a.as.mutation(api.invitations.accept, { token }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
    expect(await t.run((ctx) => ctx.db.query("joined").collect())).toEqual([]);
  });

  test("a revoked invitation can't be accepted", async () => {
    const { a, b, ws } = await fixture();
    const { token, invitationId } = await a.as.mutation(
      api.invitations.create,
      { workspaceId: ws, role: "viewer" },
    );
    await a.as.mutation(api.invitations.revoke, {
      workspaceId: ws,
      invitationId,
    });
    expect((await b.as.query(api.invitations.peek, { token }))?.state).toBe(
      "revoked",
    );
    await expect(
      b.as.mutation(api.invitations.accept, { token }),
    ).rejects.toMatchObject({ data: { code: expect.any(String) } });
    expect(
      await b.as.query(api.members.permissions, { workspaceId: ws }),
    ).toBeNull();
  });

  test("an expired invitation can't be accepted", async () => {
    const { a, b, ws } = await fixture();
    const { token } = await a.as.mutation(api.invitations.create, {
      workspaceId: ws,
      role: "viewer",
    });
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.now() + 16 * 60_000);
      expect((await b.as.query(api.invitations.peek, { token }))?.state).toBe(
        "expired",
      );
      await expect(
        b.as.mutation(api.invitations.accept, { token }),
      ).rejects.toMatchObject({ data: { code: expect.any(String) } });
    } finally {
      vi.useRealTimers();
    }
    expect(
      await b.as.query(api.members.permissions, { workspaceId: ws }),
    ).toBeNull();
  });

  test("an invitation with a temporary grant gives a grant, not a membership", async () => {
    const { t, a, b, ws } = await fixture();
    const { token } = await a.as.mutation(api.invitations.create, {
      workspaceId: ws,
      role: "viewer",
      temporary: 60_000,
    });
    const peeked = await b.as.query(api.invitations.peek, { token });
    expect(peeked).toMatchObject({ hasGrant: true, role: "admin" });
    const before = Date.now();
    const result = await b.as.mutation(api.invitations.accept, { token });
    expect(result).toEqual({ workspaceId: ws, outcome: "grant" });

    const perms = await b.as.query(api.members.permissions, {
      workspaceId: ws,
    });
    expect(perms).toMatchObject({
      role: "admin",
      via: "grant",
      isOwner: false,
    });
    expect(perms?.expiresAt).toBeGreaterThanOrEqual(before + 60_000);
    expect(perms?.expiresAt).toBeLessThanOrEqual(Date.now() + 60_000);

    // Not a member: the member list holds only the owner.
    const members = await a.as.query(api.members.list, {
      workspaceId: ws,
      paginationOpts: page,
    });
    expect(members.page.map((m) => m.person)).toEqual([a.id]);
    // But the joined row makes the workspace appear in B's list.
    const mine = await b.as.query(api.workspaces.mine, {});
    expect(mine).toMatchObject([{ workspaceId: ws, via: "grant" }]);
    expect(
      (
        await t.run((ctx) =>
          ctx.db
            .query("joined")
            .withIndex("by_person", (q) => q.eq("person", b.id))
            .collect(),
        )
      ).length,
    ).toBe(1);
  });

  test("the seventh member is refused", async () => {
    const { t, a, ws } = await fixture();
    for (let i = 0; i < 5; i++) {
      const p = await signUp(t);
      const { token } = await a.as.mutation(api.invitations.create, {
        workspaceId: ws,
        role: "viewer",
      });
      await p.as.mutation(api.invitations.accept, { token });
    }
    const seventh = await signUp(t);
    const { token } = await a.as.mutation(api.invitations.create, {
      workspaceId: ws,
      role: "viewer",
    });
    await expect(
      seventh.as.mutation(api.invitations.accept, { token }),
    ).rejects.toMatchObject({ data: { code: "CAP_MEMBERS" } });
    expect(
      await seventh.as.query(api.members.permissions, { workspaceId: ws }),
    ).toBeNull();
    // A grant invitation is not a membership, so a full workspace still takes it.
    const grantInvite = await a.as.mutation(api.invitations.create, {
      workspaceId: ws,
      role: "viewer",
      temporary: 120_000,
    });
    expect(
      await seventh.as.mutation(api.invitations.accept, {
        token: grantInvite.token,
      }),
    ).toMatchObject({ outcome: "grant" });
  });

  test("the fourth open grant is refused and creates nothing", async () => {
    const { t, a, ws } = await fixture();
    for (let i = 0; i < 3; i++) {
      const p = await signUp(t);
      const { token } = await a.as.mutation(api.invitations.create, {
        workspaceId: ws,
        role: "viewer",
        temporary: 300_000,
      });
      await p.as.mutation(api.invitations.accept, { token });
    }
    const fourth = await signUp(t);
    const { token } = await a.as.mutation(api.invitations.create, {
      workspaceId: ws,
      role: "viewer",
      temporary: 300_000,
    });
    await expect(
      fourth.as.mutation(api.invitations.accept, { token }),
    ).rejects.toMatchObject({ data: { code: "CAP_GRANTS" } });
    expect(
      await fourth.as.query(api.members.permissions, { workspaceId: ws }),
    ).toBeNull();
    expect(
      await t.run((ctx) =>
        ctx.db
          .query("joined")
          .withIndex("by_person", (q) => q.eq("person", fourth.id))
          .collect(),
      ),
    ).toEqual([]);
    expect((await a.as.query(api.invitations.peek, { token }))?.state).toBe(
      "pending",
    );
  });

  test("the sixth open invitation is refused", async () => {
    const { a, ws } = await fixture();
    for (let i = 0; i < 5; i++) {
      await a.as.mutation(api.invitations.create, {
        workspaceId: ws,
        role: "viewer",
      });
    }
    await expect(
      a.as.mutation(api.invitations.create, {
        workspaceId: ws,
        role: "viewer",
      }),
    ).rejects.toMatchObject({ data: { code: "CAP_INVITATIONS" } });
    const open = await a.as.query(api.invitations.list, { workspaceId: ws });
    expect(open.filter((i) => i.state === "pending")).toHaveLength(5);
  });

  test("list returns invitations without tokens", async () => {
    const { a, ws } = await fixture();
    await a.as.mutation(api.invitations.create, {
      workspaceId: ws,
      role: "editor",
    });
    await a.as.mutation(api.invitations.create, {
      workspaceId: ws,
      role: "viewer",
      temporary: 300_000,
    });
    const list = await a.as.query(api.invitations.list, { workspaceId: ws });
    expect(list).toHaveLength(2);
    expect(list.map((i) => i.hasGrant).sort()).toEqual([false, true]);
    for (const i of list) {
      expect(Object.keys(i).sort()).toEqual([
        "expiresAt",
        "hasGrant",
        "invitationId",
        "role",
        "state",
      ]);
    }
  });

  test("an editor can't invite, list or revoke", async () => {
    const { t, a, b, ws } = await fixture();
    const { invitationId } = await a.as.mutation(api.invitations.create, {
      workspaceId: ws,
      role: "viewer",
    });
    const { token } = await a.as.mutation(api.invitations.create, {
      workspaceId: ws,
      role: "editor",
    });
    await b.as.mutation(api.invitations.accept, { token });
    await expect(
      b.as.mutation(api.invitations.create, {
        workspaceId: ws,
        role: "viewer",
      }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
    await expect(
      b.as.query(api.invitations.list, { workspaceId: ws }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
    await expect(
      b.as.mutation(api.invitations.revoke, { workspaceId: ws, invitationId }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
    expect(t).toBeDefined();
  });

  test("a workspace id of another table is refused and a stranger can't invite", async () => {
    const { a, b, ws } = await fixture();
    await expect(
      a.as.mutation(api.invitations.create, {
        workspaceId: a.id as unknown as Id<"workspaces">,
        role: "viewer",
      }),
    ).rejects.toThrow(/Validator|v\.id/);
    await expect(
      b.as.mutation(api.invitations.create, {
        workspaceId: ws,
        role: "viewer",
      }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
  });

  test("the first-party refusals pass through with a code", async () => {
    const { b } = await fixture();
    await expect(
      b.as.mutation(api.invitations.accept, { token: "nope" }),
    ).rejects.toMatchObject({ data: { code: expect.any(String) } });
  });
});

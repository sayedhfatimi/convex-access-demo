/// <reference types="vite/client" />
import { afterEach, describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import { access, workspace } from "./access";
import { MAX_OPEN_GRANTS } from "./constants";
import { HAND_OUT } from "./errors";
import { setup, signUp } from "./test.setup";

async function fixture(role: "viewer" | "editor" | "admin" = "viewer") {
  const t = setup();
  const a = await signUp(t);
  const b = await signUp(t);
  const ws = await a.as.mutation(api.workspaces.create, {});
  const { token } = await a.as.mutation(api.invitations.create, {
    workspaceId: ws,
    role,
  });
  await b.as.mutation(api.invitations.accept, { token });
  return { t, a, b, ws };
}

const trail = async (
  a: Awaited<ReturnType<typeof signUp>>,
  ws: Parameters<typeof workspace>[0],
) =>
  (
    await a.as.run((ctx) =>
      access.listAudit(ctx, workspace(ws), { numItems: 100, cursor: null }),
    )
  ).page;

afterEach(() => {
  vi.useRealTimers();
});

describe("grants", () => {
  test("an admin grants a viewer admin for one minute and the viewer's permissions gain the grant's patterns and its expiresAt", async () => {
    const { a, b, ws } = await fixture("viewer");
    const before = Date.now();
    await a.as.mutation(api.grants.open, {
      workspaceId: ws,
      person: b.id,
      durationMs: 60_000,
      reasonIndex: 1,
    });
    const perms = await b.as.query(api.members.permissions, {
      workspaceId: ws,
    });
    // The grant outranks the viewer's membership, so it is the reported source.
    expect(perms).toMatchObject({ role: "admin", via: "grant" });
    expect(perms?.patterns).toContain("grants.open");
    expect(perms?.expiresAt).toBeGreaterThanOrEqual(before + 60_000);
    expect(perms?.expiresAt).toBeLessThanOrEqual(Date.now() + 60_000);
    const list = await a.as.query(api.grants.list, { workspaceId: ws });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      role: "admin",
      reason: "Reviewing the board",
      personName: expect.any(String),
      openedByName: expect.any(String),
      viaInvitation: false,
      expiresAt: perms?.expiresAt,
    });
  });

  test("at expiresAt the grant closes by itself", async () => {
    vi.useFakeTimers();
    const { t, a, b, ws } = await fixture("viewer");
    await a.as.mutation(api.grants.open, {
      workspaceId: ws,
      person: b.id,
      durationMs: 60_000,
      reasonIndex: 0,
    });
    expect(
      (await b.as.query(api.members.permissions, { workspaceId: ws }))
        ?.patterns,
    ).toContain("grants.open");
    vi.advanceTimersByTime(60_001);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const after = await b.as.query(api.members.permissions, {
      workspaceId: ws,
    });
    expect(after).toMatchObject({ role: "viewer", via: "membership" });
    expect(after?.patterns).not.toContain("grants.open");
    expect(after?.expiresAt).toBeUndefined();
    expect((await trail(a, ws)).map((e) => e.action)).toContain(
      "grant.expired",
    );
    expect(await a.as.query(api.grants.list, { workspaceId: ws })).toEqual([]);
    const closed = await a.as.query(api.grants.list, {
      workspaceId: ws,
      includeClosed: true,
    });
    expect(closed).toHaveLength(1);
    expect(closed[0]?.closeReason).toBe("expired");
  });

  test("closing early cancels the expiry", async () => {
    vi.useFakeTimers();
    const { t, a, b, ws } = await fixture("viewer");
    const grantId = await a.as.mutation(api.grants.open, {
      workspaceId: ws,
      person: b.id,
      durationMs: 60_000,
      reasonIndex: 0,
    });
    await a.as.mutation(api.grants.close, { workspaceId: ws, grantId });
    expect(
      (await b.as.query(api.members.permissions, { workspaceId: ws }))
        ?.patterns,
    ).not.toContain("grants.open");
    vi.advanceTimersByTime(61_000);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const actions = (await trail(a, ws)).map((e) => e.action);
    expect(actions).toContain("grant.closed");
    expect(actions).not.toContain("grant.expired");
    const closed = await a.as.query(api.grants.list, {
      workspaceId: ws,
      includeClosed: true,
    });
    expect(closed).toHaveLength(1);
    expect(closed[0]?.closeReason).toBe("revoked");
  });

  test("the holder can close their own grant", async () => {
    const { a, b, ws } = await fixture("viewer");
    const grantId = await a.as.mutation(api.grants.open, {
      workspaceId: ws,
      person: b.id,
      durationMs: 120_000,
      reasonIndex: 2,
    });
    await b.as.mutation(api.grants.close, { workspaceId: ws, grantId });
    expect(
      (await b.as.query(api.members.permissions, { workspaceId: ws }))
        ?.patterns,
    ).not.toContain("grants.open");
  });

  test("a viewer holding a temporary admin grant can't hand out access", async () => {
    const { t, a, b, ws } = await fixture("viewer");
    const c = await signUp(t);
    const { token } = await a.as.mutation(api.invitations.create, {
      workspaceId: ws,
      role: "viewer",
    });
    await c.as.mutation(api.invitations.accept, { token });
    const card = await a.as.mutation(api.cards.add, {
      workspaceId: ws,
      label: 0,
    });
    await a.as.mutation(api.grants.open, {
      workspaceId: ws,
      person: b.id,
      durationMs: 300_000,
      reasonIndex: 0,
    });
    // `delegate: false`: the component refuses, the demo says why.
    const refused = { data: { code: "FORBIDDEN", message: HAND_OUT } };
    await expect(
      b.as.mutation(api.invitations.create, { workspaceId: ws, role: "admin" }),
    ).rejects.toMatchObject(refused);
    await expect(
      b.as.mutation(api.invitations.create, {
        workspaceId: ws,
        role: "viewer",
        temporary: 60_000,
      }),
    ).rejects.toMatchObject(refused);
    await expect(
      b.as.mutation(api.members.assign, {
        workspaceId: ws,
        person: c.id,
        role: "admin",
      }),
    ).rejects.toMatchObject(refused);
    await expect(
      b.as.mutation(api.grants.open, {
        workspaceId: ws,
        person: c.id,
        durationMs: 60_000,
        reasonIndex: 0,
      }),
    ).rejects.toMatchObject(refused);
    // Nothing was handed out.
    const invitations = await a.as.query(api.invitations.list, {
      workspaceId: ws,
    });
    expect(invitations.filter((i) => i.state === "pending")).toEqual([]);
    expect(await a.as.query(api.grants.list, { workspaceId: ws })).toHaveLength(
      1,
    );
    expect(
      await c.as.query(api.members.permissions, { workspaceId: ws }),
    ).toMatchObject({ role: "viewer", via: "membership" });
    // Admin work that hands out nothing still works under the grant.
    await b.as.mutation(api.cards.remove, { cardId: card });
    await b.as.mutation(api.members.suspend, { workspaceId: ws, person: c.id });
    expect(
      await c.as.query(api.members.permissions, { workspaceId: ws }),
    ).toBeNull();
    expect(await a.as.query(api.cards.list, { workspaceId: ws })).toEqual([]);
  });

  test("a grant can't resume a suspended member, a real admin can", async () => {
    const { t, a, b, ws } = await fixture("viewer");
    const c = await signUp(t);
    const { token } = await a.as.mutation(api.invitations.create, {
      workspaceId: ws,
      role: "viewer",
    });
    await c.as.mutation(api.invitations.accept, { token });
    await a.as.mutation(api.members.suspend, { workspaceId: ws, person: c.id });
    await a.as.mutation(api.grants.open, {
      workspaceId: ws,
      person: b.id,
      durationMs: 300_000,
      reasonIndex: 0,
    });
    await expect(
      b.as.mutation(api.members.resume, { workspaceId: ws, person: c.id }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN", message: HAND_OUT } });
    await a.as.mutation(api.members.resume, { workspaceId: ws, person: c.id });
    expect(
      await c.as.query(api.members.permissions, { workspaceId: ws }),
    ).toMatchObject({ role: "viewer", via: "membership" });
  });

  test("a real admin can still hand out access", async () => {
    const { t, a, b, ws } = await fixture("admin");
    const c = await signUp(t);
    const { token } = await b.as.mutation(api.invitations.create, {
      workspaceId: ws,
      role: "viewer",
    });
    await c.as.mutation(api.invitations.accept, { token });
    await b.as.mutation(api.members.assign, {
      workspaceId: ws,
      person: c.id,
      role: "editor",
    });
    await b.as.mutation(api.grants.open, {
      workspaceId: ws,
      person: c.id,
      durationMs: 60_000,
      reasonIndex: 0,
    });
    expect(await a.as.query(api.grants.list, { workspaceId: ws })).toHaveLength(
      1,
    );
  });

  test("an editor can't open a grant", async () => {
    const { a, b, ws } = await fixture("editor");
    await expect(
      b.as.mutation(api.grants.open, {
        workspaceId: ws,
        person: a.id,
        durationMs: 60_000,
        reasonIndex: 0,
      }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
  });

  test("grants.open refuses a person who isn't a member", async () => {
    const { t, a, ws } = await fixture("viewer");
    const c = await signUp(t);
    await expect(
      a.as.mutation(api.grants.open, {
        workspaceId: ws,
        person: c.id,
        durationMs: 60_000,
        reasonIndex: 0,
      }),
    ).rejects.toMatchObject({ data: { code: "INVALID" } });
    expect(await a.as.query(api.grants.list, { workspaceId: ws })).toEqual([]);
  });

  test("a duration that isn't one of the three is refused by the validator", async () => {
    const { a, b, ws } = await fixture("viewer");
    await expect(
      a.as.mutation(api.grants.open, {
        workspaceId: ws,
        person: b.id,
        // @ts-expect-error not one of the three durations
        durationMs: 90_000,
        reasonIndex: 0,
      }),
    ).rejects.toThrow();
    expect(await a.as.query(api.grants.list, { workspaceId: ws })).toEqual([]);
  });

  test("a reason index out of range is refused", async () => {
    const { a, b, ws } = await fixture("viewer");
    for (const reasonIndex of [3, -1, 1.5]) {
      await expect(
        a.as.mutation(api.grants.open, {
          workspaceId: ws,
          person: b.id,
          durationMs: 60_000,
          reasonIndex,
        }),
      ).rejects.toMatchObject({ data: { code: "INVALID" } });
    }
  });

  test("the fourth open grant is refused", async () => {
    const { a, b, ws } = await fixture("viewer");
    for (let i = 0; i < MAX_OPEN_GRANTS; i++) {
      await a.as.mutation(api.grants.open, {
        workspaceId: ws,
        person: b.id,
        durationMs: 300_000,
        reasonIndex: 0,
      });
    }
    await expect(
      a.as.mutation(api.grants.open, {
        workspaceId: ws,
        person: b.id,
        durationMs: 300_000,
        reasonIndex: 0,
      }),
    ).rejects.toMatchObject({ data: { code: "CAP_GRANTS" } });
    expect(await a.as.query(api.grants.list, { workspaceId: ws })).toHaveLength(
      MAX_OPEN_GRANTS,
    );
  });
});

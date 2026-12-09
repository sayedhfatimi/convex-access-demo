/// <reference types="vite/client" />
import { describe, expect, test, vi } from "vitest";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { access, workspace } from "./access";
import { setup, signUp } from "./test.setup";

type T = ReturnType<typeof setup>;

/** Add `person` to the workspace as `role`, the way the system path would. */
async function addMember(
  t: T,
  ws: Id<"workspaces">,
  person: Id<"users">,
  role: "admin" | "editor" | "viewer",
) {
  await t.run((ctx) =>
    access
      .asSystem("test", "add a member")
      .assign(ctx, workspace(ws), person, role),
  );
}

async function fixture() {
  const t = setup();
  const a = await signUp(t);
  const b = await signUp(t);
  const c = await signUp(t);
  const ws = await a.as.mutation(api.workspaces.create, {});
  return { t, a, b, c, ws };
}

describe("members", () => {
  test("an admin changes a viewer to editor and the editor's permissions change", async () => {
    const { t, a, b, ws } = await fixture();
    await addMember(t, ws, b.id, "viewer");
    const before = await b.as.query(api.members.permissions, {
      workspaceId: ws,
    });
    expect(before).toMatchObject({ role: "viewer", isOwner: false });
    expect(before?.patterns).not.toContain("cards.write");
    await a.as.mutation(api.members.assign, {
      workspaceId: ws,
      person: b.id,
      role: "editor",
    });
    const after = await b.as.query(api.members.permissions, {
      workspaceId: ws,
    });
    expect(after).toMatchObject({ role: "editor", via: "membership" });
    expect(after?.patterns).toContain("cards.write");
    expect(after?.expiresAt).toBeUndefined();
  });

  test("the list shows the role after an assign", async () => {
    const { t, a, b, ws } = await fixture();
    await addMember(t, ws, b.id, "viewer");
    await a.as.mutation(api.members.assign, {
      workspaceId: ws,
      person: b.id,
      role: "editor",
    });
    const audit = await a.as.query(api.members.list, {
      workspaceId: ws,
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(audit.page.find((m) => m.person === b.id)?.role).toBe("editor");
  });

  test("an editor can't assign", async () => {
    const { t, b, c, ws } = await fixture();
    await addMember(t, ws, b.id, "editor");
    await addMember(t, ws, c.id, "viewer");
    await expect(
      b.as.mutation(api.members.assign, {
        workspaceId: ws,
        person: c.id,
        role: "editor",
      }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
  });

  test("an admin can't change the owner's role (the ceiling)", async () => {
    const { t, a, b, ws } = await fixture();
    await addMember(t, ws, b.id, "admin");
    await expect(
      b.as.mutation(api.members.assign, {
        workspaceId: ws,
        person: a.id,
        role: "viewer",
      }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
    expect(
      await a.as.query(api.members.permissions, { workspaceId: ws }),
    ).toMatchObject({ role: "admin", isOwner: true });
  });

  test("an admin can't remove the owner", async () => {
    const { t, a, b, ws } = await fixture();
    await addMember(t, ws, b.id, "admin");
    for (const fn of [api.members.revoke, api.members.suspend] as const) {
      await expect(
        b.as.mutation(fn, { workspaceId: ws, person: a.id }),
      ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
    }
    expect(
      await a.as.query(api.members.permissions, { workspaceId: ws }),
    ).toMatchObject({ isOwner: true });
  });

  test("a target id is never the caller", async () => {
    const { a, ws } = await fixture();
    await expect(
      a.as.mutation(api.members.assign, {
        workspaceId: ws,
        person: a.id,
        role: "viewer",
      }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
  });

  test("a suspended member fails every check and keeps their row", async () => {
    const { t, a, b, ws } = await fixture();
    await addMember(t, ws, b.id, "editor");
    await a.as.mutation(api.members.suspend, { workspaceId: ws, person: b.id });
    expect(
      await b.as.query(api.members.permissions, { workspaceId: ws }),
    ).toBeNull();
    const page = await a.as.query(api.members.list, {
      workspaceId: ws,
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(page.page.find((m) => m.person === b.id)).toMatchObject({
      suspended: true,
      role: "editor",
    });
    await a.as.mutation(api.members.resume, { workspaceId: ws, person: b.id });
    expect(
      await b.as.query(api.members.permissions, { workspaceId: ws }),
    ).toMatchObject({ role: "editor" });
  });

  test("revoke removes a member", async () => {
    const { t, a, b, ws } = await fixture();
    await addMember(t, ws, b.id, "viewer");
    await a.as.mutation(api.members.revoke, { workspaceId: ws, person: b.id });
    expect(
      await b.as.query(api.members.permissions, { workspaceId: ws }),
    ).toBeNull();
  });

  test("list returns each member with a generated name", async () => {
    const { t, a, b, ws } = await fixture();
    await addMember(t, ws, b.id, "viewer");
    const page = await a.as.query(api.members.list, {
      workspaceId: ws,
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(page.page).toHaveLength(2);
    for (const m of page.page) {
      expect(m.name).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
    }
    expect(page.page.find((m) => m.person === a.id)).toMatchObject({
      isOwner: true,
      role: "admin",
    });
  });

  test("leave and transfer", async () => {
    const { t, a, b, ws } = await fixture();
    await addMember(t, ws, b.id, "editor");
    // The owner can't leave.
    await expect(
      a.as.mutation(api.members.leave, { workspaceId: ws }),
    ).rejects.toMatchObject({ data: { code: "CONFLICT" } });
    await a.as.mutation(api.members.transfer, { workspaceId: ws, to: b.id });
    expect((await t.run((ctx) => ctx.db.get("workspaces", ws)))?.owner).toBe(
      b.id,
    );
    expect(
      await b.as.query(api.members.permissions, { workspaceId: ws }),
    ).toMatchObject({ isOwner: true });
    expect(
      await a.as.query(api.members.permissions, { workspaceId: ws }),
    ).toMatchObject({ isOwner: false, role: "admin" });
    // Now A can leave.
    await a.as.mutation(api.members.leave, { workspaceId: ws });
    expect(
      await a.as.query(api.members.permissions, { workspaceId: ws }),
    ).toBeNull();
  });

  test("transfer refuses a new owner who already owns three workspaces", async () => {
    const { t, a, b, ws } = await fixture();
    for (let i = 0; i < 3; i++) await b.as.mutation(api.workspaces.create, {});
    await addMember(t, ws, b.id, "admin");
    await expect(
      a.as.mutation(api.members.transfer, { workspaceId: ws, to: b.id }),
    ).rejects.toMatchObject({ data: { code: "CAP_WORKSPACES" } });
    expect((await t.run((ctx) => ctx.db.get("workspaces", ws)))?.owner).toBe(
      a.id,
    );
  });

  test("only the owner can transfer", async () => {
    const { t, b, c, ws } = await fixture();
    await addMember(t, ws, b.id, "admin");
    await addMember(t, ws, c.id, "viewer");
    await expect(
      b.as.mutation(api.members.transfer, { workspaceId: ws, to: c.id }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
  });

  test("assign, revoke, suspend, resume and transfer refuse a person who isn't a member", async () => {
    const { t, a, c, ws } = await fixture();
    const args = { workspaceId: ws, person: c.id };
    const calls = [
      a.as.mutation(api.members.assign, { ...args, role: "viewer" }),
      a.as.mutation(api.members.revoke, args),
      a.as.mutation(api.members.suspend, args),
      a.as.mutation(api.members.resume, args),
      a.as.mutation(api.members.transfer, { workspaceId: ws, to: c.id }),
    ];
    for (const call of calls) {
      await expect(call).rejects.toMatchObject({ data: { code: "INVALID" } });
    }
    // Nothing was created for C.
    expect(
      await c.as.query(api.members.permissions, { workspaceId: ws }),
    ).toBeNull();
    expect((await t.run((ctx) => ctx.db.get("workspaces", ws)))?.owner).toBe(
      a.id,
    );
  });

  test("a workspace id of another table or a deleted workspace is refused before any read", async () => {
    const { t, a, b, ws } = await fixture();
    // Another table's id fails validation.
    await expect(
      a.as.query(api.members.permissions, {
        workspaceId: a.id as unknown as Id<"workspaces">,
      }),
    ).rejects.toThrow(/Validator|v\.id/);
    // A workspace the caller isn't in.
    await expect(
      b.as.query(api.members.list, {
        workspaceId: ws,
        paginationOpts: { numItems: 10, cursor: null },
      }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
    expect(
      await b.as.query(api.members.permissions, { workspaceId: ws }),
    ).toBeNull();
    // A deleted workspace.
    vi.useFakeTimers();
    try {
      await a.as.mutation(api.workspaces.remove, { workspaceId: ws });
      await t.finishAllScheduledFunctions(vi.runAllTimers);
    } finally {
      vi.useRealTimers();
    }
    await expect(
      a.as.query(api.members.list, {
        workspaceId: ws,
        paginationOpts: { numItems: 10, cursor: null },
      }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
    await expect(
      a.as.mutation(api.members.assign, {
        workspaceId: ws,
        person: b.id,
        role: "viewer",
      }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
  });

  test("a write refused by the writes limit spends nothing and changes nothing", async () => {
    const { t, a, b, ws } = await fixture();
    await addMember(t, ws, b.id, "viewer");
    vi.useFakeTimers();
    try {
      // 1 create above + 14 more writes empties the 15-token bucket.
      for (let i = 0; i < 14; i++) {
        await a.as.mutation(api.members.assign, {
          workspaceId: ws,
          person: b.id,
          role: i % 2 === 0 ? "editor" : "viewer",
        });
      }
      await expect(
        a.as.mutation(api.members.assign, {
          workspaceId: ws,
          person: b.id,
          role: "editor",
        }),
      ).rejects.toMatchObject({ data: { code: "TOO_FAST" } });
      // The last accepted assign made B a viewer; the refused one changed nothing.
      expect(
        await b.as.query(api.members.permissions, { workspaceId: ws }),
      ).toMatchObject({ role: "viewer" });
    } finally {
      vi.useRealTimers();
    }
  });

  test("a signed-out caller is refused", async () => {
    const { t, b, ws } = await fixture();
    await expect(
      t.mutation(api.members.leave, { workspaceId: ws }),
    ).rejects.toMatchObject({ data: { code: "UNAUTHENTICATED" } });
    expect(b.id).toBeDefined();
  });
});

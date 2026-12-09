/// <reference types="vite/client" />
import { describe, expect, test } from "vitest";
import { api } from "./_generated/api";
import { access, workspace } from "./access";
import { MAX_CARDS } from "./constants";
import { setup, signUp } from "./test.setup";

async function fixture(role?: "viewer" | "editor" | "admin") {
  const t = setup();
  const a = await signUp(t);
  const b = await signUp(t);
  const ws = await a.as.mutation(api.workspaces.create, {});
  if (role) {
    const { token } = await a.as.mutation(api.invitations.create, {
      workspaceId: ws,
      role,
    });
    await b.as.mutation(api.invitations.accept, { token });
  }
  return { t, a, b, ws };
}

describe("cards", () => {
  test("a viewer reads but can't add", async () => {
    const { a, b, ws } = await fixture("viewer");
    await a.as.mutation(api.cards.add, { workspaceId: ws, label: 0 });
    const list = await b.as.query(api.cards.list, { workspaceId: ws });
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      label: "Draft the launch note",
      authorName: expect.any(String),
    });
    await expect(
      b.as.mutation(api.cards.add, { workspaceId: ws, label: 1 }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
  });

  test("an editor adds and removes their own card but not another's", async () => {
    const { a, b, ws } = await fixture("editor");
    const theirs = await a.as.mutation(api.cards.add, {
      workspaceId: ws,
      label: 2,
    });
    const mine = await b.as.mutation(api.cards.add, {
      workspaceId: ws,
      label: 3,
    });
    await expect(
      b.as.mutation(api.cards.remove, { cardId: theirs }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
    await b.as.mutation(api.cards.remove, { cardId: mine });
    const list = await a.as.query(api.cards.list, { workspaceId: ws });
    expect(list.map((c) => c.cardId)).toEqual([theirs]);
  });

  test("an admin removes anyone's", async () => {
    const { a, b, ws } = await fixture("editor");
    const card = await b.as.mutation(api.cards.add, {
      workspaceId: ws,
      label: 4,
    });
    await a.as.mutation(api.cards.remove, { cardId: card });
    expect(await a.as.query(api.cards.list, { workspaceId: ws })).toEqual([]);
  });

  test("a label index out of range is refused", async () => {
    const { a, ws } = await fixture();
    for (const label of [12, -1, 1.5]) {
      await expect(
        a.as.mutation(api.cards.add, { workspaceId: ws, label }),
      ).rejects.toMatchObject({ data: { code: "INVALID" } });
    }
    expect(await a.as.query(api.cards.list, { workspaceId: ws })).toEqual([]);
  });

  test("the 31st card is refused", async () => {
    const { t, a, ws } = await fixture();
    for (let i = 0; i < MAX_CARDS; i++) {
      await t.run((ctx) =>
        ctx.db.insert("cards", { workspaceId: ws, label: 0, author: a.id }),
      );
    }
    await expect(
      a.as.mutation(api.cards.add, { workspaceId: ws, label: 0 }),
    ).rejects.toMatchObject({ data: { code: "CAP_CARDS" } });
    expect(await a.as.query(api.cards.list, { workspaceId: ws })).toHaveLength(
      MAX_CARDS,
    );
  });

  test("acting under a grant records the grant session once", async () => {
    const { a, b, ws } = await fixture();
    const { token } = await a.as.mutation(api.invitations.create, {
      workspaceId: ws,
      role: "viewer",
      temporary: 300_000,
    });
    await b.as.mutation(api.invitations.accept, { token });
    const sessions = async () =>
      (
        await a.as.run((ctx) =>
          access.listAudit(ctx, workspace(ws), { numItems: 50, cursor: null }),
        )
      ).page.filter((e) => e.action === "grant.sessionOpened").length;
    expect(await sessions()).toBe(0);
    await b.as.mutation(api.cards.add, { workspaceId: ws, label: 5 });
    expect(await sessions()).toBe(1);
    await b.as.mutation(api.cards.add, { workspaceId: ws, label: 6 });
    expect(await sessions()).toBe(1);
  });

  test("a viewer's remove is FORBIDDEN even for their own card", async () => {
    const { t, a, b, ws } = await fixture("viewer");
    const card = await t.run((ctx) =>
      ctx.db.insert("cards", { workspaceId: ws, label: 0, author: b.id }),
    );
    await expect(
      b.as.mutation(api.cards.remove, { cardId: card }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
    expect(await a.as.query(api.cards.list, { workspaceId: ws })).toHaveLength(
      1,
    );
  });

  test("a moderator of workspace X can't remove a card of workspace Y", async () => {
    const { a, b } = await fixture("admin");
    // B administers X (via the invitation) but has no part in Y, which A owns.
    const other = await a.as.mutation(api.workspaces.create, {});
    const card = await a.as.mutation(api.cards.add, {
      workspaceId: other,
      label: 0,
    });
    await expect(
      b.as.mutation(api.cards.remove, { cardId: card }),
    ).rejects.toMatchObject({ data: { code: "FORBIDDEN" } });
    expect(
      await a.as.query(api.cards.list, { workspaceId: other }),
    ).toHaveLength(1);
  });

  test("removing a deleted card gives NOT_FOUND", async () => {
    const { a, ws } = await fixture();
    const card = await a.as.mutation(api.cards.add, {
      workspaceId: ws,
      label: 0,
    });
    await a.as.mutation(api.cards.remove, { cardId: card });
    await expect(
      a.as.mutation(api.cards.remove, { cardId: card }),
    ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
  });

  test("no card is added to a workspace whose row is already gone", async () => {
    const { t, a, ws } = await fixture();
    // The window of an erasure: the row is deleted, the scope is not yet.
    await t.run((ctx) => ctx.db.delete("workspaces", ws));
    await expect(
      a.as.mutation(api.cards.add, { workspaceId: ws, label: 0 }),
    ).rejects.toMatchObject({ data: { code: "NOT_FOUND" } });
    const cards = await t.run((ctx) => ctx.db.query("cards").collect());
    expect(cards).toHaveLength(0);
  });
});

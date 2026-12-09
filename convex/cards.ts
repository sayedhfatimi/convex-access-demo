import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { access, workspace } from "./access";
import { CARD_LABELS, MAX_CARDS } from "./constants";
import { CAP_CARDS, refuse } from "./errors";
import { signedIn, throttle } from "./guard";
import { namesOf } from "./users";

export const list = query({
  args: { workspaceId: v.id("workspaces") },
  returns: v.array(
    v.object({
      cardId: v.id("cards"),
      label: v.string(),
      authorName: v.string(),
      authorId: v.id("users"),
      createdAt: v.number(),
    }),
  ),
  handler: async (ctx, { workspaceId }) => {
    await access.require(ctx, workspace(workspaceId), "cards.read");
    const cards = await ctx.db
      .query("cards")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
      .order("desc")
      .take(MAX_CARDS);
    const names = await namesOf(
      ctx,
      cards.map((c) => c.author),
    );
    return cards.map((c) => ({
      cardId: c._id,
      label: CARD_LABELS[c.label] ?? CARD_LABELS[0],
      authorName: names.get(c.author) ?? "Deleted person",
      authorId: c.author,
      createdAt: c._creationTime,
    }));
  },
});

export const add = mutation({
  args: { workspaceId: v.id("workspaces"), label: v.number() },
  returns: v.id("cards"),
  handler: async (ctx, { workspaceId, label }) => {
    const userId = await signedIn(ctx);
    await throttle(ctx, userId);
    const result = await access.require(
      ctx,
      workspace(workspaceId),
      "cards.write",
    );
    // The row goes before the scope while a workspace is being erased.
    if (!(await ctx.db.get("workspaces", workspaceId))) {
      refuse("NOT_FOUND", "That workspace is gone.");
    }
    if (!Number.isInteger(label) || label < 0 || label >= CARD_LABELS.length) {
      refuse("INVALID", "Pick one of the card labels.");
    }
    const existing = await ctx.db
      .query("cards")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
      .take(MAX_CARDS);
    if (existing.length >= MAX_CARDS) refuse("CAP_CARDS", CAP_CARDS);
    const id = await ctx.db.insert("cards", {
      workspaceId,
      label,
      author: userId,
    });
    if (result.via === "grant") await access.noteGrantSession(ctx, result);
    return id;
  },
});

// #region remove
export const remove = mutation({
  args: { cardId: v.id("cards") },
  returns: v.null(),
  handler: async (ctx, { cardId }) => {
    const userId = await signedIn(ctx);
    await throttle(ctx, userId);
    const card = await ctx.db.get("cards", cardId);
    if (!card) refuse("NOT_FOUND", "That card is gone.");
    const scope = workspace(card.workspaceId);
    let result: Awaited<ReturnType<typeof access.require>>;
    if (await access.can(ctx, scope, "cards.moderate")) {
      result = await access.require(ctx, scope, "cards.moderate");
    } else if (card.author === userId) {
      result = await access.require(ctx, scope, "cards.write");
    } else {
      refuse("FORBIDDEN", "Only a moderator can remove another person's card.");
    }
    await ctx.db.delete("cards", cardId);
    if (result.via === "grant") await access.noteGrantSession(ctx, result);
    return null;
  },
});
// #endregion

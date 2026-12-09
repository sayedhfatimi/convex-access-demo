import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  internalMutation,
  type MutationCtx,
  mutation,
  query,
} from "./_generated/server";
import { access, workspace } from "./access";
import { MAX_OWNED_WORKSPACES } from "./constants";
import { CAP_WORKSPACES, DAILY_LIMIT, refuse } from "./errors";
import { signedIn, throttle } from "./guard";
import { rateLimiter } from "./limits";
import { ANIMALS } from "./names";

const MAX_LISTED = 20;
const BATCH = 256;

// #region create
export const create = mutation({
  args: {},
  returns: v.id("workspaces"),
  handler: async (ctx) => {
    const userId = await signedIn(ctx);
    await throttle(ctx, userId);
    const owned = await ctx.db
      .query("workspaces")
      .withIndex("by_owner", (q) => q.eq("owner", userId))
      .take(MAX_OWNED_WORKSPACES + 1);
    if (owned.length >= MAX_OWNED_WORKSPACES) {
      refuse("CAP_WORKSPACES", CAP_WORKSPACES);
    }
    // Check, then limit: a refused create spends no daily budget.
    const daily = await rateLimiter.check(ctx, "workspacesDaily");
    if (!daily.ok) refuse("DAILY_LIMIT", DAILY_LIMIT);
    await rateLimiter.limit(ctx, "workspacesDaily");
    const animal = ANIMALS[Math.floor(Math.random() * ANIMALS.length)];
    const id = await ctx.db.insert("workspaces", {
      name: `${animal} workspace`,
      owner: userId,
      createdAt: Date.now(),
    });
    await access.createScope(ctx, workspace(id), { ownerRole: "admin" });
    return id;
  },
});
// #endregion

export const mine = query({
  args: {},
  returns: v.array(
    v.object({
      workspaceId: v.id("workspaces"),
      name: v.string(),
      role: v.string(),
      isOwner: v.boolean(),
      via: v.string(),
    }),
  ),
  handler: async (ctx) => {
    const caller = await access.caller(ctx);
    const userId = caller && ctx.db.normalizeId("users", caller.subject);
    if (!userId) return [];
    const ids = new Set<Id<"workspaces">>();
    // #region my-scopes
    for (const s of await access.myScopes(ctx, "workspace")) {
      const id = ctx.db.normalizeId("workspaces", s.scopeId);
      if (id) ids.add(id);
    }
    // #endregion
    const joined = await ctx.db
      .query("joined")
      .withIndex("by_person", (q) => q.eq("person", userId))
      .take(MAX_LISTED * 2);
    for (const j of joined) ids.add(j.workspaceId);

    const out = [];
    for (const id of ids) {
      if (out.length >= MAX_LISTED) break;
      const row = await ctx.db.get("workspaces", id);
      if (!row) continue;
      const perms = await access.permissions(ctx, workspace(id));
      if (!perms) continue;
      out.push({
        workspaceId: id,
        name: row.name,
        role: perms.role,
        isOwner: perms.isOwner,
        via: perms.via,
      });
    }
    return out;
  },
});

/** Delete one batch of the workspace's scope and its `joined` rows. */
async function deleteBatch(
  ctx: MutationCtx,
  id: Id<"workspaces">,
  signedInCall: boolean,
): Promise<void> {
  const joined = await ctx.db
    .query("joined")
    .withIndex("by_workspace", (q) => q.eq("workspaceId", id))
    .take(BATCH);
  for (const j of joined) await ctx.db.delete("joined", j._id);
  const system = access.asSystem("demo", "owner deleted the workspace", {
    allowSignedIn: signedInCall,
  });
  const { more } = await system.deleteScope(ctx, workspace(id));
  if (more || joined.length === BATCH) {
    await ctx.scheduler.runAfter(0, internal.workspaces.finishDelete, {
      workspaceId: id,
    });
  }
}

export const remove = mutation({
  args: { workspaceId: v.id("workspaces") },
  returns: v.null(),
  handler: async (ctx, { workspaceId }) => {
    const userId = await signedIn(ctx);
    await throttle(ctx, userId);
    await access.require(ctx, workspace(workspaceId), "workspace.delete");
    const cards = await ctx.db
      .query("cards")
      .withIndex("by_workspace", (q) => q.eq("workspaceId", workspaceId))
      .collect();
    for (const c of cards) await ctx.db.delete("cards", c._id);
    await ctx.db.delete("workspaces", workspaceId);
    await deleteBatch(ctx, workspaceId, true);
    return null;
  },
});

export const finishDelete = internalMutation({
  args: { workspaceId: v.id("workspaces") },
  returns: v.null(),
  handler: async (ctx, { workspaceId }) => {
    await deleteBatch(ctx, workspaceId, false);
    return null;
  },
});

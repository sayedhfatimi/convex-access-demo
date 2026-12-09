import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import { access, workspace } from "./access";
import { MAX_OWNED_WORKSPACES } from "./constants";
import { CAP_WORKSPACES, refuse } from "./errors";
import { memberOf, requireOwnAdmin, signedIn, throttle } from "./guard";
import { namesOf } from "./users";

export const vRole = v.union(
  v.literal("admin"),
  v.literal("editor"),
  v.literal("viewer"),
);

/** Audit metadata the demo attaches to every change; never taken from args. */
const META = { metadata: { via: "demo" } } as const;

export const list = query({
  args: {
    workspaceId: v.id("workspaces"),
    paginationOpts: paginationOptsValidator,
  },
  returns: v.object({
    page: v.array(
      v.object({
        person: v.id("users"),
        name: v.string(),
        role: v.string(),
        isOwner: v.boolean(),
        suspended: v.boolean(),
      }),
    ),
    isDone: v.boolean(),
    continueCursor: v.string(),
  }),
  handler: async (ctx, { workspaceId, paginationOpts }) => {
    const result = await access.listMembers(ctx, workspace(workspaceId), {
      ...paginationOpts,
      numItems: Math.min(paginationOpts.numItems, 100),
    });
    const rows = result.page.flatMap((m) => {
      const person = ctx.db.normalizeId("users", m.subject);
      return person ? [{ person, member: m }] : [];
    });
    const names = await namesOf(
      ctx,
      rows.map((r) => r.person),
    );
    return {
      page: rows.map(({ person, member }) => ({
        person,
        name: names.get(person) ?? "Deleted person",
        role: member.role,
        isOwner: member.isOwner,
        suspended: member.suspended,
      })),
      isDone: result.isDone,
      continueCursor: result.continueCursor,
    };
  },
});

// #region permissions
export const permissions = query({
  args: { workspaceId: v.id("workspaces") },
  returns: v.union(
    v.null(),
    v.object({
      role: v.string(),
      isOwner: v.boolean(),
      via: v.string(),
      patterns: v.array(v.string()),
      expiresAt: v.optional(v.number()),
    }),
  ),
  handler: async (ctx, { workspaceId }) => {
    const scope = workspace(workspaceId);
    const perms = await access.permissions(ctx, scope);
    if (!perms) return null;
    const out: {
      role: string;
      isOwner: boolean;
      via: string;
      patterns: string[];
      expiresAt?: number;
    } = {
      role: perms.role,
      isOwner: perms.isOwner,
      via: perms.via,
      patterns: perms.patterns,
    };
    // `via` reports the first source (membership) even when a grant also
    // applies, so read the expiry whenever the caller holds `grants.open`.
    if (perms.patterns.includes("grants.open")) {
      const me = await access.caller(ctx);
      const grants = await access.listGrants(ctx, scope);
      const own = grants.filter(
        (g) => g.grantId === perms.grantId || g.subject === me?.subject,
      );
      const last = Math.max(...own.map((g) => g.expiresAt));
      if (own.length > 0) out.expiresAt = last;
    }
    return out;
  },
});
// #endregion

// #region assign
export const assign = mutation({
  args: { workspaceId: v.id("workspaces"), person: v.id("users"), role: vRole },
  returns: v.string(),
  handler: async (ctx, { workspaceId, person, role }) => {
    const userId = await signedIn(ctx);
    await throttle(ctx, userId);
    await requireOwnAdmin(ctx, workspaceId, userId);
    await memberOf(ctx, workspaceId, person);
    return await access.assign(ctx, workspace(workspaceId), person, role, META);
  },
});
// #endregion

export const revoke = mutation({
  args: { workspaceId: v.id("workspaces"), person: v.id("users") },
  returns: v.null(),
  handler: async (ctx, { workspaceId, person }) => {
    const userId = await signedIn(ctx);
    await throttle(ctx, userId);
    await memberOf(ctx, workspaceId, person);
    await access.revoke(ctx, workspace(workspaceId), person, META);
    return null;
  },
});

export const suspend = mutation({
  args: { workspaceId: v.id("workspaces"), person: v.id("users") },
  returns: v.null(),
  handler: async (ctx, { workspaceId, person }) => {
    const userId = await signedIn(ctx);
    await throttle(ctx, userId);
    await memberOf(ctx, workspaceId, person);
    await access.suspend(ctx, workspace(workspaceId), person, META);
    return null;
  },
});

export const resume = mutation({
  args: { workspaceId: v.id("workspaces"), person: v.id("users") },
  returns: v.null(),
  handler: async (ctx, { workspaceId, person }) => {
    const userId = await signedIn(ctx);
    await throttle(ctx, userId);
    await requireOwnAdmin(ctx, workspaceId, userId);
    await memberOf(ctx, workspaceId, person);
    await access.resume(ctx, workspace(workspaceId), person, META);
    return null;
  },
});

export const leave = mutation({
  args: { workspaceId: v.id("workspaces") },
  returns: v.null(),
  handler: async (ctx, { workspaceId }) => {
    const userId = await signedIn(ctx);
    await throttle(ctx, userId);
    await access.leave(ctx, workspace(workspaceId), META);
    return null;
  },
});

export const transfer = mutation({
  args: { workspaceId: v.id("workspaces"), to: v.id("users") },
  returns: v.null(),
  handler: async (ctx, { workspaceId, to }) => {
    const userId = await signedIn(ctx);
    await throttle(ctx, userId);
    await memberOf(ctx, workspaceId, to);
    const owned = await ctx.db
      .query("workspaces")
      .withIndex("by_owner", (q) => q.eq("owner", to))
      .take(MAX_OWNED_WORKSPACES);
    if (owned.length >= MAX_OWNED_WORKSPACES) {
      refuse("CAP_WORKSPACES", CAP_WORKSPACES);
    }
    // No `freshWithin`: Convex Auth reports no sign-in time to step up from.
    await access.transferOwnership(ctx, workspace(workspaceId), to, META);
    // Ownership moves only here, and retention finds owned workspaces by it.
    await ctx.db.patch("workspaces", workspaceId, { owner: to as Id<"users"> });
    return null;
  },
});

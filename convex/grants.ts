import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { access, workspace } from "./access";
import { GRANT_REASONS, MAX_OPEN_GRANTS } from "./constants";
import { CAP_GRANTS, refuse } from "./errors";
import { memberOf, requireOwnAdmin, signedIn, throttle } from "./guard";
import { namesOf } from "./users";

/** Audit metadata the demo attaches to every change; never taken from args. */
const META = { metadata: { via: "demo" } } as const;
const MAX_LISTED = 20;

/** The subject behind a grant's opener, or "" for the system. */
const openerOf = (actor: { type: string; subject?: string }) =>
  actor.subject ?? "";

// #region open
export const open = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    person: v.id("users"),
    durationMs: v.union(
      v.literal(60_000),
      v.literal(120_000),
      v.literal(300_000),
    ),
    // An index into GRANT_REASONS (named so, not `reason`: no arg carries free text).
    reasonIndex: v.number(),
  },
  returns: v.string(),
  handler: async (ctx, { workspaceId, person, durationMs, reasonIndex }) => {
    const userId = await signedIn(ctx);
    await throttle(ctx, userId);
    await requireOwnAdmin(ctx, workspaceId, userId);
    // Non-members come in only by invitation.
    await memberOf(ctx, workspaceId, person);
    if (
      !Number.isInteger(reasonIndex) ||
      reasonIndex < 0 ||
      reasonIndex >= GRANT_REASONS.length
    ) {
      refuse("INVALID", "Pick one of the grant reasons.");
    }
    const scope = workspace(workspaceId);
    // The opener holds `grants.open`, so they can count the open grants.
    const open = await access.listGrants(ctx, scope);
    if (open.length >= MAX_OPEN_GRANTS) refuse("CAP_GRANTS", CAP_GRANTS);
    const grantId = await access.openGrant(ctx, scope, {
      subject: person,
      role: "admin",
      kind: "temporary",
      reason: GRANT_REASONS[reasonIndex],
      durationMs,
      ...META,
    });
    const mine = await ctx.db
      .query("joined")
      .withIndex("by_person", (q) => q.eq("person", person))
      .take(100);
    if (!mine.some((j) => j.workspaceId === workspaceId)) {
      await ctx.db.insert("joined", { person, workspaceId });
    }
    return grantId;
  },
});
// #endregion

export const close = mutation({
  args: { workspaceId: v.id("workspaces"), grantId: v.string() },
  returns: v.null(),
  handler: async (ctx, { workspaceId, grantId }) => {
    const userId = await signedIn(ctx);
    await throttle(ctx, userId);
    await access.closeGrant(ctx, workspace(workspaceId), grantId, META);
    return null;
  },
});

export const list = query({
  args: {
    workspaceId: v.id("workspaces"),
    includeClosed: v.optional(v.boolean()),
  },
  returns: v.array(
    v.object({
      grantId: v.string(),
      personName: v.string(),
      openedByName: v.string(),
      role: v.string(),
      reason: v.string(),
      expiresAt: v.number(),
      closedAt: v.optional(v.number()),
      closeReason: v.optional(v.string()),
    }),
  ),
  handler: async (ctx, { workspaceId, includeClosed }) => {
    const grants = (
      await access.listGrants(ctx, workspace(workspaceId), { includeClosed })
    ).slice(0, MAX_LISTED);
    const ids = grants.flatMap((g) => {
      const subject = ctx.db.normalizeId("users", g.subject);
      const by = ctx.db.normalizeId("users", openerOf(g.openedBy));
      return [subject, by].flatMap((id) => (id ? [id] : []));
    });
    const names = await namesOf(ctx, ids);
    const nameOf = (raw: string) => {
      const id = ctx.db.normalizeId("users", raw);
      return (id && names.get(id)) ?? "Deleted person";
    };
    return grants.map((g) => ({
      grantId: g.grantId,
      personName: nameOf(g.subject),
      openedByName: nameOf(openerOf(g.openedBy)),
      role: g.role,
      reason: g.reason,
      expiresAt: g.expiresAt,
      closedAt: g.closedAt,
      closeReason: g.closeReason,
    }));
  },
});

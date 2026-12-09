import { v } from "convex/values";
import { components } from "./_generated/api";
import { mutation, query } from "./_generated/server";
import { access, workspace } from "./access";
import {
  GRANT_REASONS,
  MAX_MEMBERS,
  MAX_OPEN_GRANTS,
  MAX_OPEN_INVITATIONS,
} from "./constants";
import { CAP_GRANTS, CAP_INVITATIONS, CAP_MEMBERS, refuse } from "./errors";
import { requireOwnAdmin, signedIn, throttle } from "./guard";
import { vRole } from "./members";

const META = { metadata: { via: "demo" } } as const;
const EXPIRES_IN_MS = 15 * 60_000;
const MAX_LISTED = 20;

// #region invite
export const create = mutation({
  args: {
    workspaceId: v.id("workspaces"),
    role: vRole,
    temporary: v.optional(
      v.union(v.literal(60_000), v.literal(120_000), v.literal(300_000)),
    ),
  },
  returns: v.object({ token: v.string(), invitationId: v.string() }),
  handler: async (ctx, { workspaceId, role, temporary }) => {
    const userId = await signedIn(ctx);
    await throttle(ctx, userId);
    await requireOwnAdmin(ctx, workspaceId, userId);
    const scope = workspace(workspaceId);
    const open = await access.listInvitations(ctx, scope, { state: "pending" });
    if (open.length >= MAX_OPEN_INVITATIONS) {
      refuse("CAP_INVITATIONS", CAP_INVITATIONS);
    }
    // Every demo grant is `admin`; the invited role only applies to a membership.
    return await access.invite(ctx, scope, {
      target: "demo-link",
      bind: "bearer",
      role: temporary ? "admin" : role,
      expiresInMs: EXPIRES_IN_MS,
      ...(temporary
        ? {
            grant: {
              kind: "temporary" as const,
              reason: GRANT_REASONS[0],
              durationMs: temporary,
            },
          }
        : {}),
      ...META,
    });
  },
});
// #endregion

export const list = query({
  args: { workspaceId: v.id("workspaces") },
  returns: v.array(
    v.object({
      invitationId: v.string(),
      role: v.string(),
      state: v.string(),
      expiresAt: v.number(),
      hasGrant: v.boolean(),
    }),
  ),
  handler: async (ctx, { workspaceId }) => {
    const all = await access.listInvitations(ctx, workspace(workspaceId));
    return all.slice(0, MAX_LISTED).map((i) => ({
      invitationId: i.invitationId,
      role: i.role,
      state: i.state,
      expiresAt: i.expiresAt,
      hasGrant: i.grantKind !== undefined,
    }));
  },
});

export const revoke = mutation({
  args: { workspaceId: v.id("workspaces"), invitationId: v.string() },
  returns: v.null(),
  handler: async (ctx, { workspaceId, invitationId }) => {
    const userId = await signedIn(ctx);
    await throttle(ctx, userId);
    await access.revokeInvitation(
      ctx,
      workspace(workspaceId),
      invitationId,
      META,
    );
    return null;
  },
});

export const peek = query({
  args: { token: v.string() },
  returns: v.union(
    v.null(),
    v.object({
      workspaceName: v.string(),
      role: v.string(),
      hasGrant: v.boolean(),
      expiresAt: v.number(),
      state: v.string(),
    }),
  ),
  handler: async (ctx, { token }) => {
    const invitation = await access.peekInvitation(ctx, token);
    if (invitation?.kind !== "workspace") return null;
    const id = ctx.db.normalizeId("workspaces", invitation.scopeId);
    const row = id && (await ctx.db.get("workspaces", id));
    if (!row) return null;
    return {
      workspaceName: row.name,
      role: invitation.role,
      hasGrant: invitation.grantKind !== undefined,
      expiresAt: invitation.expiresAt,
      state: invitation.state,
    };
  },
});

// #region accept
export const accept = mutation({
  args: { token: v.string() },
  returns: v.object({
    workspaceId: v.id("workspaces"),
    outcome: v.union(v.literal("membership"), v.literal("grant")),
  }),
  handler: async (ctx, { token }) => {
    const userId = await signedIn(ctx);
    await throttle(ctx, userId);
    const invitation = await access.peekInvitation(ctx, token);
    if (invitation?.state === "pending" && invitation.grantKind !== undefined) {
      // The accepter has no `grants.open`, so count open grants through the component.
      const grants = await ctx.runQuery(components.access.grants.list, {
        kind: invitation.kind,
        scopeId: invitation.scopeId,
        view: "admin",
        includeClosed: false,
      });
      if (grants.length >= MAX_OPEN_GRANTS) refuse("CAP_GRANTS", CAP_GRANTS);
    }
    if (invitation?.state === "pending" && invitation.grantKind === undefined) {
      // The accepter isn't a member yet, so count through the component.
      const members = (await ctx.runQuery(components.access.members.list, {
        kind: invitation.kind,
        scopeId: invitation.scopeId,
        paginationOpts: { numItems: MAX_MEMBERS, cursor: null },
      })) as { page: unknown[] };
      if (members.page.length >= MAX_MEMBERS) {
        refuse("CAP_MEMBERS", CAP_MEMBERS);
      }
    }
    const result = await access.acceptInvitation(ctx, token, META);
    const workspaceId = ctx.db.normalizeId("workspaces", result.scopeId);
    if (!workspaceId) refuse("NOT_FOUND", "That workspace no longer exists.");
    const mine = await ctx.db
      .query("joined")
      .withIndex("by_person", (q) => q.eq("person", userId))
      .take(100);
    if (!mine.some((j) => j.workspaceId === workspaceId)) {
      await ctx.db.insert("joined", { person: userId, workspaceId });
    }
    return { workspaceId, outcome: result.outcome };
  },
});
// #endregion

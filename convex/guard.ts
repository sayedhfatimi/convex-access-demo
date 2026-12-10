import { ConvexError } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { access, workspace } from "./access";
import { HAND_OUT, refuse, TOO_FAST } from "./errors";
import { rateLimiter } from "./limits";

/** The signed-in person's `users` id, from `ctx.auth` only. */
export async function signedIn(ctx: QueryCtx): Promise<Id<"users">> {
  const caller = await access.caller(ctx);
  const id = caller && ctx.db.normalizeId("users", caller.subject);
  if (!id || !(await ctx.db.get("users", id))) {
    refuse("UNAUTHENTICATED", "Sign in to use the demo.");
  }
  return id;
}

/** Take one `writes` token for the person; refuse when they are out. */
export async function throttle(
  ctx: MutationCtx,
  userId: Id<"users">,
): Promise<void> {
  const { ok } = await rateLimiter.limit(ctx, "writes", { key: userId });
  if (!ok) refuse("TOO_FAST", TOO_FAST);
}

/** Refuse unless `person` is a member of the workspace (not a grant-only holder). */
export async function memberOf(
  ctx: QueryCtx,
  ws: Id<"workspaces">,
  person: Id<"users">,
): Promise<void> {
  const page = await access.listMembers(ctx, workspace(ws), {
    numItems: 50,
    cursor: null,
  });
  if (!page.page.some((m) => m.subject === person)) {
    refuse("INVALID", "That person is not a member of this workspace.");
  }
}

// #region hand-out
/**
 * Run a change that hands out access: invite, assign, resume or open a grant.
 * The policy declares the `temporary` grant kind `delegate: false`, so the
 * component refuses one made through such a grant alone. When the caller's
 * access comes from that grant, the refusal says why.
 */
export async function handingOut<T>(
  ctx: QueryCtx,
  ws: Id<"workspaces">,
  change: () => Promise<T>,
): Promise<T> {
  try {
    return await change();
  } catch (error) {
    if (isForbidden(error)) {
      const perms = await access.permissions(ctx, workspace(ws));
      if (perms?.via === "grant") refuse("FORBIDDEN", HAND_OUT);
    }
    throw error;
  }
}
// #endregion

const isForbidden = (error: unknown) =>
  error instanceof ConvexError &&
  typeof error.data === "object" &&
  error.data !== null &&
  error.data.code === "FORBIDDEN";

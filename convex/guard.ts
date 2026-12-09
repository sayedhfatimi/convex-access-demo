import type { Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { access, workspace } from "./access";
import { refuse, TOO_FAST } from "./errors";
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

// #region own-admin
/**
 * Refuse unless the caller's own membership is `admin` (or they own the
 * workspace) and not suspended. A temporary grant never suffices: it could
 * otherwise be used to hand lasting access to a second account.
 */
export async function requireOwnAdmin(
  ctx: QueryCtx,
  ws: Id<"workspaces">,
  userId: Id<"users">,
): Promise<void> {
  const page = await access.listMembers(ctx, workspace(ws), {
    numItems: 50,
    cursor: null,
  });
  const mine = page.page.find((m) => m.subject === userId);
  if (!mine || mine.suspended || !(mine.role === "admin" || mine.isOwner)) {
    refuse(
      "FORBIDDEN",
      "Only a workspace admin can hand out access; a temporary grant can't.",
    );
  }
}
// #endregion

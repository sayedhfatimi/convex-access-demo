import { getAuthUserId } from "@convex-dev/auth/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import {
  internalMutation,
  type MutationCtx,
  type QueryCtx,
  query,
} from "./_generated/server";
import { BUSY, DAILY_LIMIT, refuse } from "./errors";
import { rateLimiter } from "./limits";
import { randomName } from "./names";

// #region new-person
export const create = internalMutation({
  args: {
    method: v.object({
      name: v.literal("usernamePassword"),
      profile: v.object({}),
    }),
  },
  returns: v.id("users"),
  handler: async (ctx: MutationCtx) => {
    // Check both before consuming either, so a burst refusal spends no
    // daily budget.
    const burst = await rateLimiter.check(ctx, "signUpBurst");
    const daily = await rateLimiter.check(ctx, "signUpDaily");
    if (!burst.ok) refuse("BUSY", BUSY);
    if (!daily.ok) refuse("DAILY_LIMIT", DAILY_LIMIT);
    await rateLimiter.limit(ctx, "signUpBurst");
    await rateLimiter.limit(ctx, "signUpDaily");
    return await ctx.db.insert("users", {
      name: randomName(),
      createdAt: Date.now(),
    });
  },
});
// #endregion

export const me = query({
  args: {},
  returns: v.union(
    v.object({ id: v.id("users"), name: v.string(), createdAt: v.number() }),
    v.null(),
  ),
  handler: async (ctx) => {
    const id = await getAuthUserId(ctx);
    if (id === null) return null;
    const user = await ctx.db.get("users", id);
    return user && { id: user._id, name: user.name, createdAt: user.createdAt };
  },
});

/** Map user ids to their generated names. */
export async function namesOf(
  ctx: Pick<QueryCtx, "db">,
  ids: Id<"users">[],
): Promise<Map<Id<"users">, string>> {
  const out = new Map<Id<"users">, string>();
  for (const id of new Set(ids)) {
    const user = await ctx.db.get("users", id);
    out.set(id, user?.name ?? "Deleted person");
  }
  return out;
}

import { ConvexError, v } from "convex/values";
import { components, internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { access, workspace } from "./access";

export const RETENTION_MS = 24 * 60 * 60 * 1000;
export const MAX_ROUNDS = 50;
const CARD_BATCH = 100;
const BATCH = 256;

const retention = () =>
  access.asSystem("retention", "demo data older than 24 hours");

/**
 * One step towards erasing a workspace the person owns: cards, then the
 * scope, then the row, which is deleted last. Returns nothing; the next
 * round finds the same workspace again until the row is gone.
 */
async function eraseWorkspace(
  ctx: MutationCtx,
  ws: Doc<"workspaces">,
): Promise<void> {
  const cards = await ctx.db
    .query("cards")
    .withIndex("by_workspace", (q) => q.eq("workspaceId", ws._id))
    .take(CARD_BATCH);
  for (const c of cards) await ctx.db.delete("cards", c._id);
  if (cards.length === CARD_BATCH) return;

  const joined = await ctx.db
    .query("joined")
    .withIndex("by_workspace", (q) => q.eq("workspaceId", ws._id))
    .take(BATCH);
  for (const j of joined) await ctx.db.delete("joined", j._id);
  const { more } = await retention().deleteScope(ctx, workspace(ws._id));
  if (more || joined.length === BATCH) return;
  await ctx.db.delete("workspaces", ws._id);
}

/** One step towards erasing a person. */
async function erasePerson(
  ctx: MutationCtx,
  person: Doc<"users">,
): Promise<void> {
  const owned = await ctx.db
    .query("workspaces")
    .withIndex("by_owner", (q) => q.eq("owner", person._id))
    .first();
  if (owned) return eraseWorkspace(ctx, owned);

  // Refuses while the person owns a scope, hence the order above.
  const { more } = await retention().redactSubject(ctx, person._id);
  if (more) return;

  // Convex Auth deletes a session row only on sign-out, reuse detection or
  // revocation, never on expiry, so revoke them here.
  const sessions = await ctx.runQuery(components.auth.public.listSessions, {
    userId: person._id,
  });
  if (sessions.length > 0) {
    await ctx.runMutation(components.auth.public.revokeSessions, {
      sessionIds: sessions.map((s) => s.sessionId),
    });
  }
  await ctx.runMutation(components.authUsername.public.deleteUsername, {
    userId: person._id,
  });

  const joined = await ctx.db
    .query("joined")
    .withIndex("by_person", (q) => q.eq("person", person._id))
    .take(BATCH);
  for (const j of joined) await ctx.db.delete("joined", j._id);
  if (joined.length === BATCH) return;
  await ctx.db.delete("users", person._id);
}

/**
 * Erase people older than 24 hours, one step per mutation, rescheduling
 * itself until nothing is left or `MAX_ROUNDS` is reached. A person whose
 * step throws is skipped (`after` moves past them) so they cannot block
 * younger people; the next hourly run, which starts without `after`, retries.
 * The audit purge takes one step at the start and the rest once no person
 * is left to try.
 */
export const run = internalMutation({
  args: { round: v.optional(v.number()), after: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { round = 0, after }) => {
    if (round >= MAX_ROUNDS) return null;
    const cutoff = Date.now() - RETENTION_MS;
    const floor = after ?? Number.NEGATIVE_INFINITY;
    const due = await ctx.db
      .query("users")
      .withIndex("by_createdAt", (q) =>
        q.gt("createdAt", floor).lt("createdAt", cutoff),
      )
      .first();
    let again = false;
    let next = after;
    if (round === 0) {
      const { more } = await purge(ctx);
      again = more;
    }
    if (due) {
      try {
        await erasePerson(ctx, due);
      } catch (e) {
        const code =
          e instanceof ConvexError && typeof e.data?.code === "string"
            ? e.data.code
            : "ERROR";
        console.warn(`retention: skipped person ${due._id}: ${code}`);
        next = due.createdAt;
      }
      again = true;
    } else if (round > 0) {
      ({ more: again } = await purge(ctx));
    }
    if (again) {
      await ctx.scheduler.runAfter(0, internal.retention.run, {
        round: round + 1,
        ...(next === undefined ? {} : { after: next }),
      });
    }
    return null;
  },
});

const purge = (ctx: MutationCtx) =>
  retention().purgeAudit(ctx, { olderThanMs: RETENTION_MS });

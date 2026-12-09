import { paginationOptsValidator } from "convex/server";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { query } from "./_generated/server";
import { access, workspace } from "./access";
import { namesOf } from "./users";

// #region audit
export const list = query({
  args: {
    workspaceId: v.id("workspaces"),
    paginationOpts: paginationOptsValidator,
  },
  returns: v.object({
    page: v.array(
      v.object({
        at: v.number(),
        action: v.string(),
        actor: v.string(),
        target: v.optional(v.string()),
        role: v.optional(v.string()),
        grantId: v.optional(v.string()),
      }),
    ),
    isDone: v.boolean(),
    continueCursor: v.string(),
  }),
  handler: async (ctx, { workspaceId, paginationOpts }) => {
    const result = await access.listAudit(ctx, workspace(workspaceId), {
      ...paginationOpts,
      numItems: Math.min(paginationOpts.numItems, 100),
    });
    // Subjects are `users` ids for people; anything else (a bearer invitation's
    // target, say) has no generated name and is left out.
    const idOf = (raw: string | undefined): Id<"users"> | null =>
      raw === undefined ? null : ctx.db.normalizeId("users", raw);
    const people = result.page.flatMap((e) =>
      [e.actorSubject, e.subject, e.relatedSubject].flatMap((raw) => {
        const id = idOf(raw);
        return id ? [id] : [];
      }),
    );
    const names = await namesOf(ctx, people);
    const nameOf = (raw: string | undefined): string | undefined => {
      const id = idOf(raw);
      return id ? names.get(id) : undefined;
    };
    return {
      page: result.page.map((e) => ({
        at: e.at,
        action: e.action,
        actor:
          e.actor.type === "system"
            ? `system: ${e.actor.name}`
            : (nameOf(e.actorSubject) ?? "Deleted person"),
        target: nameOf(e.subject) ?? nameOf(e.relatedSubject),
        role: e.role,
        grantId: e.grantId,
      })),
      isDone: result.isDone,
      continueCursor: result.continueCursor,
    };
  },
});
// #endregion

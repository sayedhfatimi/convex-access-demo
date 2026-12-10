import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export default defineSchema({
  users: defineTable({ name: v.string(), createdAt: v.number() }).index(
    "by_createdAt",
    ["createdAt"],
  ),
  workspaces: defineTable({
    name: v.string(),
    owner: v.id("users"),
    createdAt: v.number(),
  }).index("by_owner", ["owner"]),
  cards: defineTable({
    workspaceId: v.id("workspaces"),
    label: v.number(),
    author: v.id("users"),
  }).index("by_workspace", ["workspaceId"]),
});

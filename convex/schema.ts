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
  // Who has joined which workspace (by invitation or grant), so grant-only
  // access shows up in `workspaces.mine`.
  joined: defineTable({
    person: v.id("users"),
    workspaceId: v.id("workspaces"),
  })
    .index("by_person", ["person"])
    .index("by_workspace", ["workspaceId"]),
  cards: defineTable({
    workspaceId: v.id("workspaces"),
    label: v.number(),
    author: v.id("users"),
  }).index("by_workspace", ["workspaceId"]),
});

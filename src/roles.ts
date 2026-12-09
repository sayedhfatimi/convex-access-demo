/** The workspace roles, highest first (as `convex/access.ts` declares them). */
export const ROLES = ["admin", "editor", "viewer"] as const;
export type Role = (typeof ROLES)[number];

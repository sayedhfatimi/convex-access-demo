import { defineAccess, definePolicy } from "@sayedhfatimi/convex-access";
import { convexAuth } from "@sayedhfatimi/convex-access/convex-auth";
import { components } from "./_generated/api";

const CLOUD = process.env.CONVEX_CLOUD_URL;
if (!CLOUD) throw new Error("CONVEX_CLOUD_URL is not set");
export const ISSUER = `${CLOUD}/components/auth`;

export const policy = definePolicy({
  scopes: {
    workspace: {
      issuers: [ISSUER],
      permissions: [
        "cards.read",
        "cards.write",
        "cards.moderate",
        "members.read",
        "members.manage",
        "members.invite",
        "grants.open",
        "audit.read",
        "workspace.delete",
      ],
      owner: { ownerCan: ["workspace.delete"] },
      roles: {
        admin: {
          rank: 3,
          can: ["cards.*", "members.*", "grants.open", "audit.read"],
        },
        editor: {
          rank: 2,
          can: ["cards.read", "cards.write", "members.read", "audit.read"],
        },
        viewer: { rank: 1, can: ["cards.read", "members.read"] },
      },
    },
  },
  grants: {
    temporary: { visibility: "visible", maxDurationMs: 15 * 60_000 },
  },
});

export const access = defineAccess(components.access, {
  ...policy,
  adapter: convexAuth(),
});

// Task 3 narrows `id` to `Id<"workspaces">` once that table exists.
export const workspace = (id: string) => access.scope("workspace", id);

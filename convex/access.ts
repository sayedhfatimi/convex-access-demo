import { defineAccess, definePolicy } from "@sayedhfatimi/convex-access";
import { convexAuth } from "@sayedhfatimi/convex-access/convex-auth";
import { components } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

const CLOUD = process.env.CONVEX_CLOUD_URL;
if (!CLOUD) throw new Error("CONVEX_CLOUD_URL is not set");
export const ISSUER = `${CLOUD}/components/auth`;

// #region grant-kind
// A temporary admin can't hand out access (invite, assign, resume or open
// grants), so the grant can't become lasting access for a second account of
// their own. Removing access (revoke, suspend, closing grants) still works.
const grants = {
  temporary: {
    visibility: "visible",
    maxDurationMs: 15 * 60_000,
    delegate: false,
  },
} as const;
// #endregion

// #region policy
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
  grants,
});

export const access = defineAccess(components.access, {
  ...policy,
  adapter: convexAuth(),
});
// #endregion

export const workspace = (id: Id<"workspaces">) =>
  access.scope("workspace", id);

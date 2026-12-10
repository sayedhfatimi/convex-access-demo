import accessSource from "../convex/access.ts?raw";
import auditSource from "../convex/audit.ts?raw";
import authSource from "../convex/auth.ts?raw";
import cardsSource from "../convex/cards.ts?raw";
import grantsSource from "../convex/grants.ts?raw";
import guardSource from "../convex/guard.ts?raw";
import invitationsSource from "../convex/invitations.ts?raw";
import membersSource from "../convex/members.ts?raw";
import usersSource from "../convex/users.ts?raw";
import workspacesSource from "../convex/workspaces.ts?raw";

export type Region = { file: string; source: string; region: string };

/** The code the page shows: excerpts of the real files the deployment runs. */
export const REGIONS: Region[] = [
  { file: "convex/auth.ts", source: authSource, region: "signup" },
  { file: "convex/users.ts", source: usersSource, region: "new-person" },
  { file: "convex/workspaces.ts", source: workspacesSource, region: "create" },
  {
    file: "convex/workspaces.ts",
    source: workspacesSource,
    region: "my-scopes",
  },
  {
    file: "convex/invitations.ts",
    source: invitationsSource,
    region: "invite",
  },
  {
    file: "convex/invitations.ts",
    source: invitationsSource,
    region: "accept",
  },
  { file: "convex/access.ts", source: accessSource, region: "policy" },
  { file: "convex/members.ts", source: membersSource, region: "permissions" },
  { file: "convex/cards.ts", source: cardsSource, region: "remove" },
  { file: "convex/members.ts", source: membersSource, region: "assign" },
  { file: "convex/access.ts", source: accessSource, region: "grant-kind" },
  { file: "convex/guard.ts", source: guardSource, region: "hand-out" },
  { file: "convex/grants.ts", source: grantsSource, region: "open" },
  { file: "convex/audit.ts", source: auditSource, region: "audit" },
];

/** The entries for the named regions, in the order given. */
export const regionsNamed = (...names: string[]): Region[] =>
  names.map((name) => {
    const found = REGIONS.find((r) => r.region === name);
    if (!found) throw new Error(`region ${name} not found`);
    return found;
  });

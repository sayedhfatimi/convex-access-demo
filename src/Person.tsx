import { ConvexAuthProvider } from "@convex-dev/auth/react";
import { ConvexReactClient, useConvexAuth, useQuery } from "convex/react";
import { useEffect, useMemo, useState } from "react";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { Audit } from "./Audit";
import { Cards } from "./Cards";
import { Grants } from "./Grants";
import type { Slot } from "./handoff";
import { Invitations } from "./Invitations";
import { Members } from "./Members";
import { Permissions } from "./Permissions";
import { type Pane, PaneContext, Portal } from "./pane";
import { SignIn } from "./SignIn";
import { Workspaces } from "./Workspaces";

const LABELS: Record<Slot, string> = { a: "Person A", b: "Person B" };

// One client per person for the page's life (React's development double
// render would otherwise open a second connection).
const clients = new Map<Slot, ConvexReactClient>();

function clientFor(slot: Slot): ConvexReactClient {
  const url = import.meta.env.VITE_CONVEX_URL;
  if (!url) throw new Error("VITE_CONVEX_URL is not set");
  let client = clients.get(slot);
  if (!client) {
    client = new ConvexReactClient(url);
    clients.set(slot, client);
  }
  return client;
}

/** One person's panels, under their own Convex client and sign-in. */
function PersonPanels({ slot }: { slot: Slot }) {
  const { isAuthenticated } = useConvexAuth();
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip");
  const [workspaceId, select] = useState<Id<"workspaces"> | null>(null);

  useEffect(() => {
    if (!isAuthenticated) select(null);
  }, [isAuthenticated]);

  const other: Slot = slot === "a" ? "b" : "a";
  const pane = useMemo<Pane>(
    () => ({
      slot,
      label: LABELS[slot],
      other,
      otherLabel: LABELS[other],
      me: isAuthenticated && me ? { id: me.id, name: me.name } : null,
      signedIn: isAuthenticated,
      workspaceId,
      select,
    }),
    [slot, other, isAuthenticated, me, workspaceId],
  );

  return (
    <PaneContext value={pane}>
      <Portal section="signin">
        <SignIn />
      </Portal>
      <Portal section="workspaces">
        <Workspaces />
      </Portal>
      <Portal section="invitations">
        <Invitations />
      </Portal>
      <Portal section="permissions">
        <Permissions />
        <Cards />
      </Portal>
      <Portal section="members">
        <Members />
      </Portal>
      <Portal section="grants">
        <Grants />
      </Portal>
      <Portal section="audit">
        <Audit />
      </Portal>
    </PaneContext>
  );
}

/**
 * One person: their own Convex client and their own Convex Auth session, kept
 * in this browser's local storage under the pane's own namespace.
 */
export function Person({ slot }: { slot: Slot }) {
  const [client] = useState(() => clientFor(slot));
  return (
    <ConvexAuthProvider
      client={client}
      storageNamespace={`convex-access-demo-${slot}`}
      ambientSignIns={[]}
      api={{
        refreshSession: api.auth.refreshSession,
        signOut: api.auth.signOut,
        isAuthenticated: api.auth.isAuthenticated,
      }}
    >
      <PersonPanels slot={slot} />
    </ConvexAuthProvider>
  );
}

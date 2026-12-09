import { createContext, type ReactNode, useContext } from "react";
import { createPortal } from "react-dom";
import type { Id } from "../convex/_generated/dataModel";
import type { Slot } from "./handoff";

/** The page's sections; each has a place for Person A and one for Person B. */
export type Section =
  | "signin"
  | "workspaces"
  | "invitations"
  | "permissions"
  | "members"
  | "grants"
  | "audit";

export const slotKey = (section: Section, slot: Slot) => `${section}-${slot}`;

/** The elements each person's panels render into, by `slotKey`. */
export const SlotsContext = createContext<Map<string, HTMLElement>>(new Map());

export type Pane = {
  slot: Slot;
  label: string;
  other: Slot;
  otherLabel: string;
  /** The signed-in person, once known. */
  me: { id: Id<"users">; name: string } | null;
  signedIn: boolean;
  workspaceId: Id<"workspaces"> | null;
  select: (id: Id<"workspaces"> | null) => void;
};

export const PaneContext = createContext<Pane | null>(null);

/** The pane this panel belongs to. */
export function usePane(): Pane {
  const pane = useContext(PaneContext);
  if (!pane) throw new Error("usePane needs a Person");
  return pane;
}

/**
 * Render a person's panel into its place in a section. The portal keeps the
 * person's own Convex client and session, wherever on the page it lands.
 */
export function Portal({
  section,
  children,
}: {
  section: Section;
  children: ReactNode;
}) {
  const { slot, label, me } = usePane();
  const el = useContext(SlotsContext).get(slotKey(section, slot));
  if (!el) return null;
  return createPortal(
    <>
      <h3 className="who">
        {label}
        {me && <span className="name">{me.name}</span>}
      </h3>
      {children}
    </>,
    el,
  );
}

/** What a section shows before its person can use it. */
export function Gate({
  needsWorkspace = true,
  children,
}: {
  needsWorkspace?: boolean;
  children: ReactNode;
}) {
  const { signedIn, workspaceId, label } = usePane();
  if (!signedIn) {
    return <p className="muted">{label} isn&apos;t signed in yet.</p>;
  }
  if (needsWorkspace && workspaceId === null) {
    return <p className="muted">Create or pick a workspace first.</p>;
  }
  return <>{children}</>;
}

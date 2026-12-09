export type Slot = "a" | "b";

/** A raw invitation token: 32 random bytes as base64url. */
const TOKEN = /^[A-Za-z0-9_-]{43}$/;
const PREFIX = "#invite=";

/**
 * The invitation token in `#invite=<token>`, or `null`. A fragment that starts
 * with `#invite=` is cleared from the address bar either way, so the token
 * doesn't linger in history; anything that isn't a token is ignored.
 */
export function readInviteFromHash(
  place: Pick<Location, "hash" | "pathname" | "search">,
  history: Pick<History, "replaceState"> = window.history,
): string | null {
  const { hash, pathname, search } = place;
  if (!hash.startsWith(PREFIX)) return null;
  // Read first: the live `window.location` loses the fragment on replace.
  const token = hash.slice(PREFIX.length);
  history.replaceState(null, "", pathname + search);
  return TOKEN.test(token) ? token : null;
}

/**
 * A tiny in-page store: "Hand to Person B" puts a token in B's accept box,
 * client-side only. Nothing here leaves the page.
 */
export function createHandoff() {
  const tokens: Record<Slot, string | null> = { a: null, b: null };
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of listeners) listener();
  };
  return {
    get: (slot: Slot): string | null => tokens[slot],
    give(slot: Slot, token: string): void {
      tokens[slot] = token;
      changed();
    },
    take(slot: Slot): void {
      tokens[slot] = null;
      changed();
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}

export type Handoff = ReturnType<typeof createHandoff>;

/** The page's one handoff store. */
export const handoff = createHandoff();

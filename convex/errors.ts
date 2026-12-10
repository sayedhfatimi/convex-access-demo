import { ConvexError } from "convex/values";

export const BUSY = "The demo is busy, try again in a moment.";
export const DAILY_LIMIT =
  "The demo's daily limit is reached. Try again tomorrow.";
export const TOO_FAST = "Slow down a little, then try again.";
export const CAP_WORKSPACES = "You can own up to 3 workspaces in this demo.";
export const CAP_MEMBERS = "A demo workspace holds up to 6 people.";
export const CAP_INVITATIONS =
  "A demo workspace can have up to 5 open invitations.";
export const CAP_GRANTS = "A demo workspace can have up to 3 open grants.";
export const HAND_OUT =
  "Only a workspace admin can hand out access; a temporary grant can't.";
export const CAP_CARDS = "A demo workspace holds up to 30 cards.";

/** Refuse with a message production shows (it redacts plain `Error`s). */
export function refuse(code: string, message: string): never {
  throw new ConvexError({ code, message });
}

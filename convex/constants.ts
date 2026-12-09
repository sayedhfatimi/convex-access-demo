export const MAX_OWNED_WORKSPACES = 3;
export const MAX_MEMBERS = 6;
export const MAX_OPEN_INVITATIONS = 5;
export const MAX_OPEN_GRANTS = 3;
export const MAX_CARDS = 30;

/** Fixed grant reasons: visitor text is never stored or shown, so grants and invitations pick one of these. */
export const GRANT_REASONS = [
  "Covering for a teammate",
  "Reviewing the board",
  "Helping with a task",
] as const;

/** The grant durations a visitor can pick, in milliseconds (1, 2 or 5 minutes). */
export const GRANT_DURATIONS = [60_000, 120_000, 300_000] as const;

/** Fixed card labels: visitor text is never stored or shown, so a card is an index into this list. */
export const CARD_LABELS = [
  "Draft the launch note",
  "Review the pull request",
  "Fix the flaky test",
  "Plan the next sprint",
  "Update the docs",
  "Triage new issues",
  "Book the team lunch",
  "Rotate the on-call",
  "Tidy the backlog",
  "Write the changelog",
  "Check the dashboards",
  "Thank a teammate",
] as const;

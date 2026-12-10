import { useMutation, useQuery_experimental as useQuery } from "convex/react";
import { useId, useState } from "react";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { GRANT_DURATIONS, GRANT_REASONS } from "../convex/constants";
import { Countdown } from "./Countdown";
import { Gate, usePane } from "./pane";
import { clock, Refusal, refusalOf, useRun } from "./refusal";

type Duration = (typeof GRANT_DURATIONS)[number];

function Open({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  const { me } = usePane();
  const open = useMutation(api.grants.open);
  const members = useQuery({
    query: api.members.list,
    args: { workspaceId, paginationOpts: { numItems: 10, cursor: null } },
  });
  const { pending, refusal, run, setRefusal } = useRun();
  const [person, setPerson] = useState<Id<"users"> | "">("");
  const [duration, setDuration] = useState<Duration>(GRANT_DURATIONS[0]);
  const [reason, setReason] = useState(0);
  const ids = useId();

  const others =
    members.status === "success"
      ? members.data.page.filter((m) => m.person !== me?.id)
      : [];
  // A person who has left the list (removed, or the workspace changed) is no
  // longer chosen, so Open grant never sends a stale id.
  const chosen = others.some((m) => m.person === person)
    ? (person as Id<"users">)
    : others[0]?.person;

  return (
    <>
      <div className="form">
        <label htmlFor={`${ids}-person`}>Admin grant for</label>
        <select
          id={`${ids}-person`}
          value={chosen ?? ""}
          onChange={(e) => setPerson(e.target.value as Id<"users">)}
        >
          {others.length === 0 && <option value="">no other member</option>}
          {others.map((m) => (
            <option key={m.person} value={m.person}>
              {m.name}
            </option>
          ))}
        </select>
        <label htmlFor={`${ids}-duration`}>for</label>
        <select
          id={`${ids}-duration`}
          value={duration}
          onChange={(e) => setDuration(Number(e.target.value) as Duration)}
        >
          {GRANT_DURATIONS.map((ms) => (
            <option key={ms} value={ms}>
              {ms / 60_000} min
            </option>
          ))}
        </select>
        <label htmlFor={`${ids}-reason`}>because</label>
        <select
          id={`${ids}-reason`}
          value={reason}
          onChange={(e) => setReason(Number(e.target.value))}
        >
          {GRANT_REASONS.map((text, i) => (
            <option key={text} value={i}>
              {text}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={pending}
          onClick={() => {
            if (!chosen) {
              // Nobody to pick: the list's own refusal, or there's no one yet.
              setRefusal(
                members.status === "error"
                  ? refusalOf(members.error)
                  : { message: "Invite someone first: grants go to members." },
              );
              return;
            }
            run(() =>
              open({
                workspaceId,
                person: chosen,
                durationMs: duration,
                reasonIndex: reason,
              }),
            );
          }}
        >
          Open grant
        </button>
      </div>
      <Refusal refusal={refusal} />
    </>
  );
}

function List({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  const grants = useQuery({
    query: api.grants.list,
    args: { workspaceId, includeClosed: true },
  });
  const close = useMutation(api.grants.close);
  const { pending, refusal, run } = useRun();

  return (
    <>
      <h4>Grants</h4>
      <Refusal refusal={refusal} />
      {grants.status === "pending" && <p className="muted">Loading…</p>}
      {grants.status === "error" && (
        <Refusal refusal={refusalOf(grants.error)} />
      )}
      {grants.status === "success" && grants.data.length === 0 && (
        <p className="muted">None yet.</p>
      )}
      {grants.status === "success" && grants.data.length > 0 && (
        <ul className="rows">
          {grants.data.map((g) => (
            <li key={g.grantId} className={g.closedAt ? "closed" : undefined}>
              <div>
                <strong>{g.personName}</strong>{" "}
                <span className="tag">{g.role}</span>{" "}
                <span className="muted small">
                  {g.viaInvitation
                    ? "via invitation"
                    : `from ${g.openedByName}`}
                  : {g.reason}
                </span>
              </div>
              {g.closedAt === undefined ? (
                <div className="actions">
                  <span className="grant-badge">
                    until {clock(g.expiresAt)} <Countdown to={g.expiresAt} />
                  </span>
                  <button
                    type="button"
                    className="secondary"
                    disabled={pending}
                    onClick={() =>
                      run(() => close({ workspaceId, grantId: g.grantId }))
                    }
                  >
                    Close now
                  </button>
                </div>
              ) : (
                <div className="muted small">
                  closed {clock(g.closedAt)}
                  {g.closeReason && <> ({g.closeReason})</>}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Open a time-limited admin grant; both panes count down to its exact expiry. */
export function Grants() {
  const { workspaceId } = usePane();
  return (
    <Gate>
      {workspaceId && (
        <>
          <Open key={`open-${workspaceId}`} workspaceId={workspaceId} />
          <List key={`list-${workspaceId}`} workspaceId={workspaceId} />
        </>
      )}
    </Gate>
  );
}

import { useMutation, useQuery_experimental as useQuery } from "convex/react";
import { useEffect, useId, useState, useSyncExternalStore } from "react";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { GRANT_DURATIONS } from "../convex/constants";
import { handoff } from "./handoff";
import { Gate, usePane } from "./pane";
import { clock, Refusal, refusalOf, useRun } from "./refusal";
import { ROLES, type Role } from "./roles";

const TOKEN = /^[A-Za-z0-9_-]{43}$/;

const minutes = (ms: number) => `${ms / 60_000} min`;

/** The raw token, shown once, with the two ways to pass it on. */
function Minted({ token, onDone }: { token: string; onDone: () => void }) {
  const { other, otherLabel } = usePane();
  const [copied, setCopied] = useState<"" | "copied" | "failed">("");
  const link = `${window.location.origin}/#invite=${token}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied("copied");
    } catch {
      setCopied("failed");
    }
  };
  return (
    <div className="minted">
      <p>The raw token, shown this once (the server keeps only its hash):</p>
      <p>
        <code className="token">{token}</code>
      </p>
      <div className="actions">
        <button
          type="button"
          onClick={() => {
            handoff.give(other, token);
            onDone();
          }}
        >
          Hand to {otherLabel}
        </button>
        <button type="button" className="secondary" onClick={copy}>
          Copy link
        </button>
      </div>
      <p className="muted small" aria-live="polite">
        {copied === "copied" &&
          "Copied. The token is in the link's fragment, so it never reaches a server log or a referrer."}
        {copied === "failed" && "This browser didn't allow copying."}
      </p>
    </div>
  );
}

function Invite({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  const create = useMutation(api.invitations.create);
  const revoke = useMutation(api.invitations.revoke);
  const list = useQuery({
    query: api.invitations.list,
    args: { workspaceId },
  });
  const { pending, refusal, run } = useRun();
  const [role, setRole] = useState<Role>("viewer");
  const [grant, setGrant] = useState<number | "">("");
  const [token, setToken] = useState<string | null>(null);
  const ids = useId();

  const onInvite = () =>
    run(async () => {
      const temporary =
        grant === "" ? undefined : GRANT_DURATIONS[grant as 0 | 1 | 2];
      const made = await create({ workspaceId, role, temporary });
      setToken(made.token);
    });

  return (
    <>
      <div className="form">
        <label htmlFor={`${ids}-role`}>Role</label>
        <select
          id={`${ids}-role`}
          value={role}
          onChange={(e) => setRole(e.target.value as Role)}
        >
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {r}
            </option>
          ))}
        </select>
        <label htmlFor={`${ids}-grant`}>As</label>
        <select
          id={`${ids}-grant`}
          value={grant}
          onChange={(e) =>
            setGrant(e.target.value === "" ? "" : Number(e.target.value))
          }
        >
          <option value="">a membership</option>
          {GRANT_DURATIONS.map((ms, i) => (
            <option key={ms} value={i}>
              an admin grant for {minutes(ms)}
            </option>
          ))}
        </select>
        <button type="button" disabled={pending} onClick={onInvite}>
          Invite
        </button>
      </div>
      <p className="muted small">
        Bearer invitation: whoever holds the token can accept it, for 15
        minutes.
      </p>
      <Refusal refusal={refusal} />
      {token && <Minted token={token} onDone={() => setToken(null)} />}
      <h4>Invitations</h4>
      {list.status === "pending" && <p className="muted">Loading…</p>}
      {list.status === "error" && <Refusal refusal={refusalOf(list.error)} />}
      {list.status === "success" && list.data.length === 0 && (
        <p className="muted">None yet.</p>
      )}
      {list.status === "success" && list.data.length > 0 && (
        <ul className="rows">
          {list.data.map((i) => (
            <li key={i.invitationId}>
              <span className="tag">{i.role}</span>
              {i.hasGrant && <span className="tag">grant</span>}
              <span className={`state state-${i.state}`}>{i.state}</span>
              <span className="muted small">expires {clock(i.expiresAt)}</span>
              {i.state === "pending" && (
                <button
                  type="button"
                  className="secondary"
                  disabled={pending}
                  onClick={() =>
                    run(() =>
                      revoke({ workspaceId, invitationId: i.invitationId }),
                    )
                  }
                >
                  Revoke
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Peek({ token }: { token: string }) {
  const peek = useQuery({ query: api.invitations.peek, args: { token } });
  if (peek.status === "pending") return <p className="muted">Looking…</p>;
  if (peek.status === "error")
    return <Refusal refusal={refusalOf(peek.error)} />;
  if (peek.data === null) {
    return <p className="muted">No invitation has this token.</p>;
  }
  const i = peek.data;
  return (
    <p>
      {i.workspaceName}: {i.hasGrant ? "an admin grant" : `role ${i.role}`},{" "}
      <span className={`state state-${i.state}`}>{i.state}</span>, expires{" "}
      {clock(i.expiresAt)}
    </p>
  );
}

function Accept() {
  const { slot, select } = usePane();
  const accept = useMutation(api.invitations.accept);
  const { pending, refusal, run } = useRun();
  const [value, setValue] = useState("");
  const [outcome, setOutcome] = useState<string | null>(null);
  const handed = useSyncExternalStore(handoff.subscribe, () =>
    handoff.get(slot),
  );
  const id = useId();

  useEffect(() => {
    if (handed === null) return;
    setValue(handed);
    setOutcome(null);
    handoff.take(slot);
  }, [handed, slot]);

  const token = value.trim();
  const valid = TOKEN.test(token);

  const onAccept = () =>
    run(async () => {
      const result = await accept({ token });
      setValue("");
      setOutcome(
        result.outcome === "grant"
          ? "Accepted: a time-limited admin grant."
          : "Accepted: you're a member.",
      );
      select(result.workspaceId);
    });

  return (
    <div className="accept">
      <h4>Accept an invitation</h4>
      <div className="form">
        <label htmlFor={id}>Token</label>
        <input
          id={id}
          className="token-input"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setOutcome(null);
          }}
          autoComplete="off"
          spellCheck={false}
          placeholder="Handed over, or from a link"
        />
        <button type="button" disabled={pending} onClick={onAccept}>
          Accept
        </button>
      </div>
      {valid && <Peek token={token} />}
      <Refusal refusal={refusal} />
      <p className="muted small" aria-live="polite">
        {outcome}
      </p>
    </div>
  );
}

function Panel() {
  const { workspaceId } = usePane();
  return (
    <>
      {workspaceId ? (
        // A minted token belongs to its workspace: a new workspace, a fresh form.
        <Invite key={workspaceId} workspaceId={workspaceId} />
      ) : (
        <p className="muted">Create or pick a workspace to invite to.</p>
      )}
      <Accept />
    </>
  );
}

/** Invite with a role (or a grant), hand the token over, peek and accept. */
export function Invitations() {
  return (
    <Gate needsWorkspace={false}>
      <Panel />
    </Gate>
  );
}

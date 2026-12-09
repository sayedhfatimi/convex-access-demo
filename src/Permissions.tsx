import { useQuery_experimental as useQuery } from "convex/react";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { Countdown } from "./Countdown";
import { Gate, usePane } from "./pane";
import { clock, Refusal, refusalOf } from "./refusal";

function Live({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  const perms = useQuery({
    query: api.members.permissions,
    args: { workspaceId },
  });
  if (perms.status === "pending") return <p className="muted">Loading…</p>;
  if (perms.status === "error") {
    return <Refusal refusal={refusalOf(perms.error)} />;
  }
  if (perms.data === null) {
    return (
      <p>
        <span className="tag tag-warn">no access</span> No role, no grant: every
        check here is refused.
      </p>
    );
  }
  const p = perms.data;
  return (
    <dl className="facts">
      <dt>Role</dt>
      <dd>
        <span className="tag">{p.role}</span>
        {p.expiresAt !== undefined && (
          <span className="grant-badge">
            admin until {clock(p.expiresAt)} <Countdown to={p.expiresAt} />
          </span>
        )}
      </dd>
      <dt>Owner</dt>
      <dd>{p.isOwner ? "yes" : "no"}</dd>
      <dt>Via</dt>
      <dd>
        <code>{p.via}</code>
      </dd>
      <dt>Can</dt>
      <dd className="patterns">
        {p.patterns.map((pattern) => (
          <code key={pattern} className="pattern">
            {pattern}
          </code>
        ))}
      </dd>
    </dl>
  );
}

/** `access.permissions` for the selected workspace, live. */
export function Permissions() {
  const { workspaceId } = usePane();
  return <Gate>{workspaceId && <Live workspaceId={workspaceId} />}</Gate>;
}

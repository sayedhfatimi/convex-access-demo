import { useMutation, useQuery_experimental as useQuery } from "convex/react";
import { useId, useState } from "react";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { Gate, usePane } from "./pane";
import { Refusal, refusalOf, useRun } from "./refusal";
import { ROLES, type Role } from "./roles";

type Member = {
  person: Id<"users">;
  name: string;
  role: string;
  isOwner: boolean;
  suspended: boolean;
};

type Run = ReturnType<typeof useRun>["run"];

function OtherMember({
  workspaceId,
  member,
  run,
  pending,
}: {
  workspaceId: Id<"workspaces">;
  member: Member;
  run: Run;
  pending: boolean;
}) {
  const assign = useMutation(api.members.assign);
  const suspend = useMutation(api.members.suspend);
  const resume = useMutation(api.members.resume);
  const revoke = useMutation(api.members.revoke);
  const transfer = useMutation(api.members.transfer);
  const [role, setRole] = useState<Role>(
    (ROLES as readonly string[]).includes(member.role)
      ? (member.role as Role)
      : "viewer",
  );
  const id = useId();
  const who = { workspaceId, person: member.person };

  return (
    <div className="actions">
      <label htmlFor={id} className="visually-hidden">
        New role for {member.name}
      </label>
      <select
        id={id}
        value={role}
        onChange={(e) => setRole(e.target.value as Role)}
      >
        {ROLES.map((r) => (
          <option key={r} value={r}>
            {r}
          </option>
        ))}
      </select>
      <button
        type="button"
        className="secondary"
        disabled={pending}
        onClick={() => run(() => assign({ ...who, role }))}
      >
        Set role
      </button>
      {member.suspended ? (
        <button
          type="button"
          className="secondary"
          disabled={pending}
          onClick={() => run(() => resume(who))}
        >
          Resume
        </button>
      ) : (
        <button
          type="button"
          className="secondary"
          disabled={pending}
          onClick={() => run(() => suspend(who))}
        >
          Suspend
        </button>
      )}
      <button
        type="button"
        className="secondary"
        disabled={pending}
        onClick={() => run(() => revoke(who))}
      >
        Remove
      </button>
      <button
        type="button"
        className="secondary"
        disabled={pending}
        onClick={() => run(() => transfer({ workspaceId, to: member.person }))}
      >
        Make owner
      </button>
    </div>
  );
}

function List({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  const { me, select } = usePane();
  const members = useQuery({
    query: api.members.list,
    args: { workspaceId, paginationOpts: { numItems: 10, cursor: null } },
  });
  const leave = useMutation(api.members.leave);
  const { pending, refusal, run } = useRun();

  return (
    <>
      <button
        type="button"
        className="secondary"
        disabled={pending}
        onClick={() =>
          run(async () => {
            await leave({ workspaceId });
            select(null);
          })
        }
      >
        Leave this workspace
      </button>
      <Refusal refusal={refusal} />
      {members.status === "pending" && <p className="muted">Loading…</p>}
      {members.status === "error" && (
        <Refusal refusal={refusalOf(members.error)} />
      )}
      {members.status === "success" && (
        <ul className="rows members">
          {members.data.page.map((m) => (
            <li key={m.person}>
              <div>
                <strong>{m.name}</strong>
                {m.person === me?.id && <span className="muted"> (you)</span>}{" "}
                <span className="tag">{m.role}</span>
                {m.isOwner && <span className="tag">owner</span>}
                {m.suspended && <span className="tag tag-warn">suspended</span>}
              </div>
              {m.person !== me?.id && (
                <OtherMember
                  // A role changed elsewhere resets the picker to it.
                  key={m.role}
                  workspaceId={workspaceId}
                  member={m}
                  run={run}
                  pending={pending}
                />
              )}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Change a role, suspend and resume, remove, transfer ownership, or leave. */
export function Members() {
  const { workspaceId } = usePane();
  return (
    <Gate>
      {workspaceId && <List key={workspaceId} workspaceId={workspaceId} />}
    </Gate>
  );
}

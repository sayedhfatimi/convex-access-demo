import { useMutation, useQuery_experimental as useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { Gate, usePane } from "./pane";
import { Refusal, refusalOf, useRun } from "./refusal";

function WorkspaceList() {
  const { workspaceId, select } = usePane();
  const mine = useQuery({ query: api.workspaces.mine, args: {} });
  const create = useMutation(api.workspaces.create);
  const remove = useMutation(api.workspaces.remove);
  const { pending, refusal, run } = useRun();
  // Names seen before, so a workspace this person just lost access to stays
  // selectable: its refusals are worth seeing.
  const [seen, setSeen] = useState<Record<string, string>>({});

  const list = mine.status === "success" ? mine.data : null;
  useEffect(() => {
    if (!list) return;
    setSeen((prev) =>
      list.every((w) => prev[w.workspaceId] === w.name)
        ? prev
        : {
            ...prev,
            ...Object.fromEntries(list.map((w) => [w.workspaceId, w.name])),
          },
    );
    if (workspaceId === null && list.length > 0) select(list[0].workspaceId);
  }, [list, workspaceId, select]);

  const onCreate = () =>
    run(async () => {
      const id = await create({});
      select(id);
    });
  const onRemove = (id: Id<"workspaces">) =>
    run(async () => {
      await remove({ workspaceId: id });
      select(null);
    });

  const lost =
    workspaceId !== null &&
    list !== null &&
    !list.some((w) => w.workspaceId === workspaceId);

  return (
    <>
      <button type="button" disabled={pending} onClick={onCreate}>
        Create a workspace
      </button>
      <Refusal refusal={refusal} />
      {mine.status === "pending" && <p className="muted">Loading…</p>}
      {mine.status === "error" && <Refusal refusal={refusalOf(mine.error)} />}
      {list && list.length === 0 && !lost && (
        <p className="muted">No workspaces yet.</p>
      )}
      {list && (list.length > 0 || lost) && (
        <ul className="rows">
          {list.map((w) => (
            <li key={w.workspaceId}>
              <button
                type="button"
                className="pick"
                aria-pressed={w.workspaceId === workspaceId}
                onClick={() => select(w.workspaceId)}
              >
                {w.name}
              </button>
              <span className="tag">{w.role}</span>
              {w.isOwner && <span className="tag">owner</span>}
              {w.workspaceId === workspaceId && (
                <button
                  type="button"
                  className="secondary"
                  disabled={pending}
                  onClick={() => onRemove(w.workspaceId)}
                >
                  Delete
                </button>
              )}
            </li>
          ))}
          {lost && (
            <li>
              <button type="button" className="pick" aria-pressed>
                {seen[workspaceId] ?? "This workspace"}
              </button>
              <span className="tag tag-warn">no access</span>
              <button
                type="button"
                className="secondary"
                disabled={pending}
                onClick={() => onRemove(workspaceId)}
              >
                Delete
              </button>
            </li>
          )}
        </ul>
      )}
    </>
  );
}

/** Each person's workspaces (`myScopes`), and a button to make one. */
export function Workspaces() {
  return (
    <Gate needsWorkspace={false}>
      <WorkspaceList />
    </Gate>
  );
}

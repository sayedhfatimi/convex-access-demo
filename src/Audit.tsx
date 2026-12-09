import { useQuery_experimental as useQuery } from "convex/react";
import { useState } from "react";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { Gate, usePane } from "./pane";
import { clock, Refusal, refusalOf } from "./refusal";

const PAGE = 10;
// The server's page cap.
const MAX = 100;

function Trail({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  // One page from the newest, grown by "Load more". Not the paginated hook:
  // it throws inside the client when a page turns into a refusal (a member
  // suspended mid-view), which stops every other query of the pane.
  const [numItems, setNumItems] = useState(PAGE);
  const trail = useQuery({
    query: api.audit.list,
    args: { workspaceId, paginationOpts: { numItems, cursor: null } },
  });
  if (trail.status === "pending") return <p className="muted">Loading…</p>;
  if (trail.status === "error") {
    return <Refusal refusal={refusalOf(trail.error)} />;
  }
  const { page, isDone } = trail.data;
  if (page.length === 0) return <p className="muted">Nothing yet.</p>;
  return (
    <>
      <div className="table-wrap">
        <table className="audit">
          <thead>
            <tr>
              <th scope="col">Time</th>
              <th scope="col">Actor</th>
              <th scope="col">Action</th>
              <th scope="col">Target</th>
              <th scope="col">Role</th>
            </tr>
          </thead>
          <tbody>
            {page.map((e) => (
              <tr
                key={`${e.at}-${e.action}-${e.actor}-${e.target}-${e.grantId}`}
              >
                <td>
                  <time dateTime={new Date(e.at).toISOString()}>
                    {clock(e.at)}
                  </time>
                </td>
                <td>{e.actor}</td>
                <td>
                  <code>{e.action}</code>
                  {e.grantId && <span className="tag">grant</span>}
                </td>
                <td>{e.target ?? ""}</td>
                <td>{e.role ?? ""}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!isDone && numItems < MAX && (
        <button
          type="button"
          className="secondary load-more"
          onClick={() => setNumItems((n) => Math.min(n + PAGE, MAX))}
        >
          Load more
        </button>
      )}
    </>
  );
}

/** The workspace's audit trail, newest first, with people's generated names. */
export function Audit() {
  const { workspaceId } = usePane();
  return (
    <Gate>
      {workspaceId && <Trail key={workspaceId} workspaceId={workspaceId} />}
    </Gate>
  );
}

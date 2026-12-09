import { useMutation, useQuery_experimental as useQuery } from "convex/react";
import { useId, useState } from "react";
import { api } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import { CARD_LABELS } from "../convex/constants";
import { usePane } from "./pane";
import { Refusal, refusalOf, useRun } from "./refusal";

function Board({ workspaceId }: { workspaceId: Id<"workspaces"> }) {
  const { me } = usePane();
  const cards = useQuery({ query: api.cards.list, args: { workspaceId } });
  const add = useMutation(api.cards.add);
  const remove = useMutation(api.cards.remove);
  const { pending, refusal, run } = useRun();
  const [label, setLabel] = useState(0);
  const id = useId();

  return (
    <>
      <h4>Cards</h4>
      <div className="form">
        <label htmlFor={id}>Card</label>
        <select
          id={id}
          value={label}
          onChange={(e) => setLabel(Number(e.target.value))}
        >
          {CARD_LABELS.map((text, i) => (
            <option key={text} value={i}>
              {text}
            </option>
          ))}
        </select>
        <button
          type="button"
          disabled={pending}
          onClick={() => run(() => add({ workspaceId, label }))}
        >
          Add a card
        </button>
      </div>
      <Refusal refusal={refusal} />
      {cards.status === "pending" && <p className="muted">Loading…</p>}
      {cards.status === "error" && <Refusal refusal={refusalOf(cards.error)} />}
      {cards.status === "success" && cards.data.length === 0 && (
        <p className="muted">No cards yet.</p>
      )}
      {cards.status === "success" && cards.data.length > 0 && (
        <ul className="rows cards">
          {cards.data.map((c) => (
            <li key={c.cardId}>
              <span className="card-label">{c.label}</span>
              <span className="muted small">
                by {c.authorId === me?.id ? "you" : c.authorName}
              </span>
              <button
                type="button"
                className="secondary"
                disabled={pending}
                onClick={() => run(() => remove({ cardId: c.cardId }))}
              >
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

/** A shared board for the permissions to act on; no button is ever disabled for lack of one. */
export function Cards() {
  const { workspaceId, signedIn } = usePane();
  // Permissions, above it in the same place, says why when there's nothing.
  if (!signedIn || !workspaceId) return null;
  return <Board key={workspaceId} workspaceId={workspaceId} />;
}

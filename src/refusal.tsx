import { ConvexError } from "convex/values";
import { useCallback, useState } from "react";

/** A refusal as the page shows it: the server's message and its code. */
export type RefusalInfo = { code?: string; message: string };

const FALLBACK = "Something went wrong. Try again in a moment.";

/**
 * The `{ code, message }` a `ConvexError` carries, from the demo's own
 * refusals and convex-access's (`FORBIDDEN`, `CONFLICT`, ...). Anything else
 * (a network blip, a redacted server error) gets a generic message.
 */
export function refusalOf(error: unknown): RefusalInfo {
  if (error instanceof ConvexError) {
    const data: unknown = error.data;
    if (typeof data === "object" && data !== null) {
      const message =
        "message" in data && typeof data.message === "string"
          ? data.message
          : FALLBACK;
      const code =
        "code" in data && typeof data.code === "string" ? data.code : undefined;
      return { code, message };
    }
  }
  return { message: FALLBACK };
}

/** The server's refusal, inline; the live region is always there so it is announced. */
export function Refusal({ refusal }: { refusal: RefusalInfo | null }) {
  return (
    <div className="refusal" aria-live="polite">
      {refusal && (
        <p className="refused">
          {refusal.code && <code className="code-tag">{refusal.code}</code>}{" "}
          {refusal.message}
        </p>
      )}
    </div>
  );
}

/** Run one mutation at a time, keeping its refusal for the panel to show. */
export function useRun() {
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<RefusalInfo | null>(null);
  const run = useCallback(
    async <T,>(work: () => Promise<T>): Promise<T | undefined> => {
      setPending(true);
      setRefusal(null);
      try {
        return await work();
      } catch (error) {
        setRefusal(refusalOf(error));
        return undefined;
      } finally {
        setPending(false);
      }
    },
    [],
  );
  return { pending, refusal, run, setRefusal };
}

/** A clock time, to the second. */
export const clock = (at: number) =>
  new Date(at).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });

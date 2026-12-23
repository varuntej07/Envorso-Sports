"use client";
import { useCallback, useRef, useState } from "react";
import { post } from "../../lib/post.ts";
import type { Action, Queue, ReviewRow, Setting } from "../../server/reviews.ts";

const stale = "What you see may be out of date.";

/** The one path from either view to the server. A refused action always reloads, so the screen never shows a stale offer. */
export function useQueue(initial: Queue) {
  const [queue, setQueue] = useState(initial), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const latest = useRef(0);
  const reload = useCallback(async () => {
    try {
      const response = await fetch("/api/reviews", { cache: "no-store" }), reply = await response.json();
      if (!response.ok) throw Error(reply.error);
      setQueue(reply);
      setError((shown) => (shown.startsWith(stale) ? "" : shown));
    } catch (e) {
      const why = `${stale} ${e instanceof TypeError ? "The server did not answer." : (e as Error).message}`;
      setError((shown) => (shown.includes(stale) ? shown : `${shown} ${why}`.trim()));
    }
  }, []);
  const act = useCallback(async (input: Action): Promise<ReviewRow | null> => {
    const quiet = input.action === "open" || input.action === "write";
    if (!quiet) { setBusy(true); setError(""); }
    try {
      const next = await post<Queue>("/api/reviews", input);
      setQueue(next);
      return next.rows.find((r) => r.key === input.key) ?? null;
    } catch (e) {
      setError((e as Error).message);
      await reload();
      return null;
    } finally { if (!quiet) setBusy(false); }
  }, [reload]);
  const setClock = useCallback(async (hours: number) => {
    const ticket = ++latest.current;
    setQueue((q) => ({ ...q, clock: hours }));
    try {
      const reply = await post<{ queue: Queue }>("/api/control", { set: "clock", hours } satisfies Setting);
      if (ticket === latest.current) setQueue(reply.queue); // ignore answers to older positions of the slider
    } catch (e) { setError((e as Error).message); }
  }, []);
  return { queue, busy, error, setError, act, setClock, reload };
}
export type QueueApi = ReturnType<typeof useQueue>;

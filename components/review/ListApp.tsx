"use client";
import { useEffect, useRef, useState } from "react";
import type { Queue } from "../../server/reviews.ts";
import { Clock } from "./Clock.tsx";
import { Header } from "./Header.tsx";
import { Panel } from "./Panel.tsx";
import { useQueue } from "./useQueue.ts";
import { count, money } from "../../lib/text.ts";
import { standing, toneOf } from "./words.ts";

/** The same queue and the same panel, with no 3D. */
export function ListApp({ initial, why }: { initial: Queue; why?: string }) {
  const api = useQueue(initial), { queue } = api;
  const [fan, setFan] = useState(initial.rows.find((r) => r.status === "Pending")?.fan ?? initial.rows[0].fan);
  const row = queue.rows.find((r) => r.fan === fan)!;
  const open = (next: string) => { setFan(next); api.setError(""); void api.act({ action: "open", key: queue.rows.find((r) => r.fan === next)!.key, from: "list" }); };
  const counted = useRef(false);
  useEffect(() => { if (!counted.current) { counted.current = true; void api.act({ action: "open", key: row.key, from: "list" }); } }, [api, row.key]); // the first fan is open from the start
  const next = () => { const n = queue.rows.find((r) => r.fan !== fan && (r.status === "Pending" || r.status === "Sales")); if (n) open(n.fan); };
  return (
    <div className="plain">
      <Header here="list" stopped={queue.stopped} />
      <main className="list-page">
        <div className="list-side">
          <h1>Carts to review</h1>
          {why ? <p className="error">{why === "no3d" ? "This browser cannot show 3D graphics" : "The stadium could not start"}, so here is the list. Everything works the same.</p> : null}
          <Clock hours={queue.clock} onChange={api.setClock} />
          <ul className="rows">{queue.rows.map((r) => <li key={r.fan}><button className={`tone-${toneOf(r)}`} aria-pressed={r.fan === fan} onClick={() => open(r.fan)}>
            <b>{r.fan}</b><span>{count(r.latest.seats ?? 0, "seat")}, {r.latest.section}</span><span className="state">{standing(r)}</span><span className="value">{money(r.latest.value ?? 0)}</span></button></li>)}</ul>
        </div>
        <Panel row={row} api={api} onNext={next} />
      </main>
    </div>
  );
}

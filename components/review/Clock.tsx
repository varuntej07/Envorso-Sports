"use client";
import { useMemo } from "react";
import { carts } from "../../data/carts.ts";
import { advance, evaluate, offerName } from "../../engine/evaluate.ts";

/** The hours at which some fan's decision changes, found by running the real engine forward. */
function changes() {
  const signature = (h: number) => Object.fromEntries(evaluate(advance(carts, h)).map((r) => [r.fan, r.hold || offerName(r.draft)]));
  const found: { hour: number; text: string }[] = [];
  for (let h = 1, before = signature(0); h <= 24; h++) {
    const now = signature(h);
    for (const fan of Object.keys(now)) if (now[fan] !== before[fan]) found.push({ hour: h, text: `${fan}: ${now[fan].toLowerCase()}` });
    before = now;
  }
  return found;
}

export function Clock({ hours, onChange }: { hours: number; onChange(h: number): void }) {
  const marks = useMemo(changes, []);
  const last = marks.findLast((m) => m.hour <= hours);
  return (
    <div className="clock">
      <label htmlFor="clock">{hours === 0 ? "Now" : `${hours} hour${hours === 1 ? "" : "s"} later`}</label>
      <div className="track">
        <input id="clock" type="range" min={0} max={24} step={1} value={hours} onChange={(e) => onChange(Number(e.target.value))} aria-describedby="clock-note" />
        {marks.map((m) => <i key={m.text} className={m.hour <= hours ? "past" : ""} style={{ left: `calc(${m.hour / 24} * (100% - 18px) + 9px)` }} />)}
      </div>
      <p id="clock-note" aria-live="polite">{last ? last.text : "Drag to run the rules forward"}</p>
    </div>
  );
}

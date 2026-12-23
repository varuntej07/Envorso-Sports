import type { ReviewRow } from "../../server/reviews.ts";
import { offerName } from "../../engine/evaluate.ts";
import { count, money } from "../../lib/text.ts";
import { by, toneOf } from "./words.ts";

function Bars({ seed }: { seed: string }) {
  let h = 7;
  const widths = Array.from({ length: 34 }, (_, i) => { h = (h * 31 + seed.charCodeAt(i % seed.length)) >>> 0; return 1 + ((h >>> 5) % 4); });
  const total = widths.reduce((n, w) => n + w + 1.2, 0);
  let x = 0;
  return <svg className="bars" viewBox={`0 0 ${total} 26`} preserveAspectRatio="none" aria-hidden="true">{widths.map((w, i) => { const r = i % 2 ? null : <rect key={i} x={x} y="0" width={w} height="26" />; x += w + 1.2; return r; })}</svg>;
}

/** The cart the fan left. Approving turns it over into the offer that went out. */
export function Ticket({ row, flipped }: { row: ReviewRow; flipped: boolean }) {
  const c = row.latest, merged = row.ids.length > 1;
  return (
    <div className={`ticket tone-${toneOf(row)}${flipped ? " flipped" : ""}`}>
      <div className="ticket-turn">
        <div className="ticket-face front" aria-hidden={flipped}>
          <div className="ticket-main">
            <p className="ticket-top">{c.team === "Seawolves" ? "Seattle Seawolves" : c.team}, {c.days > 0 ? `home match in ${count(c.days, "day")}` : `played ${count(-c.days, "day")} ago`}</p>
            <p className="ticket-section">{c.section}</p>
            <dl>
              <div><dt>Seats</dt><dd>{c.seats}</dd></div>
              <div><dt>Cart</dt><dd>{money(c.value ?? 0)}</dd></div>
              <div><dt>Left</dt><dd>{c.hours}h ago</dd></div>
              <div><dt>Sold</dt><dd>{c.sold}%</dd></div>
            </dl>
          </div>
          <div className="ticket-stub"><b>{row.fan}</b><Bars seed={row.ids.join()} /><span>{row.ids.join(" + ")}</span></div>
        </div>
        <div className="ticket-face back" aria-hidden={!flipped}>
          <div className="ticket-main">
            <p className="ticket-top">{row.status === "Called" ? "On the salesperson's list" : row.sent?.status === "sending" ? `Not confirmed by the ${by(row.sent.channel)} provider` : `Sent by ${by(row.sent?.channel ?? row.draft.channel)}, simulated`}</p>
            <p className="ticket-section">{row.status === "Called" ? "Phone call" : offerName(row.draft)}</p>
            <p className="ticket-code">{row.sent?.code ?? (row.status === "Called" ? `${money(c.value ?? 0)} in Club seats, no discount` : `Nothing given away on ${money(c.value ?? 0)}`)}</p>
          </div>
          <div className="ticket-stub"><b>{row.fan}</b><Bars seed={row.sent?.receipt ?? row.key} /><span>{row.sent?.receipt ?? (row.sent ? "no receipt" : "call")}</span></div>
        </div>
      </div>
      {merged && !flipped ? <p className="ticket-note">{row.ids.length} carts, one fan. {row.ids.includes("C-1008") ? "The guest checkout matched this account by email." : "Web and app, same match."}</p> : null}
    </div>
  );
}

"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { tiers } from "../../lib/bowl.ts";
import { placeOf } from "../../lib/cart-places.ts";
import type { PlaceId } from "../../lib/places.ts";
import { sections, soldShares } from "../../lib/sections.ts";
import { count, money } from "../../lib/text.ts";
import type { Queue, ReviewRow } from "../../server/reviews.ts";
import type { HoverBlock, Shot, Stadium } from "../stadium/scene.ts";
import { Stage } from "../stadium/Stage.tsx";
import { Clock } from "./Clock.tsx";
import { Header } from "./Header.tsx";
import { Panel } from "./Panel.tsx";
import { useQueue } from "./useQueue.ts";
import { standing, toneOf } from "./words.ts";

const shotFor = (r: ReviewRow): Shot => {
  const place = placeOf(r.fan);
  return !place ? { kind: "away" } : place === "clubBox" ? { kind: "box", place } : { kind: "seat", place };
};
const inWords = (n: number) => ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"][n] ?? String(n);
const flying = () => !matchMedia("(prefers-reduced-motion: reduce)").matches;

export function StadiumApp({ initial, focus, photos }: { initial: Queue; focus: string | null; photos: Record<string, string> }) {
  const api = useQueue(initial), { queue, act, reload } = api, router = useRouter();
  const [fan, setFan] = useState(focus), [stadium, setStadium] = useState<Stadium | null>(null), [hover, setHover] = useState<HoverBlock | null>(null);
  const [seated, setSeated] = useState<string | null>(null); // the fan whose view the camera has reached
  const visited = useRef(false), card = useRef<HTMLDivElement>(null), tags = useRef<Partial<Record<PlaceId, HTMLButtonElement | null>>>({});
  const row = queue.rows.find((r) => r.fan === fan) ?? null;

  const open = useCallback((next: string | null) => {
    setFan(next); setHover(null); api.setError("");
    history.replaceState(null, "", next ? `?fan=${next}` : location.pathname);
    const target = queue.rows.find((r) => r.fan === next);
    if (target) void act({ action: "open", key: target.key, from: "stadium" });
  }, [act, api, queue.rows]);

  // A shared link lands straight on a fan. That is a review being opened too.
  const counted = useRef(false);
  useEffect(() => {
    if (counted.current || !focus) return;
    counted.current = true;
    void act({ action: "open", key: initial.rows.find((r) => r.fan === focus)!.key, from: "stadium" });
  }, [act, focus, initial.rows]);

  // One effect per thing the scene has to know.
  useEffect(() => { if (stadium) for (const r of queue.rows) { const p = placeOf(r.fan); if (p) stadium.setMarker(p, toneOf(r), r.bought); } }, [stadium, queue]);
  useEffect(() => {
    if (!stadium) return;
    const compact = innerWidth < 860;
    const target = queue.rows.find((r) => r.fan === fan);
    if (target) { stadium.skip(); stadium.go(shotFor(target), false, () => setSeated(target.fan)); } else if (visited.current) stadium.go({ kind: "air" });
    visited.current = Boolean(target);
    // Slide the picture out from behind the headline, the ticket row or the open panel.
    stadium.setShift(compact ? 0 : target ? 0.155 : -0.075, compact ? (target ? 0.46 : 0.07) : target ? 0.07 : 0.055);
    return () => setSeated(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stadium, fan]);
  const otherClub = row?.holdCode === "club_not_live", days = row?.latest.days;
  useEffect(() => {
    if (!stadium) return;
    stadium.setLights(otherClub ? 0.6 : 1);
    if (days === undefined) stadium.setBoard("SEATTLE", "TAKE YOUR SEAT");
    else if (days <= 0) stadium.setBoard("LAST MATCH", `PLAYED ${count(-days, "DAY").replace("DAYs", "DAYS")} AGO`);
    else stadium.setBoard(`IN ${days} DAY${days === 1 ? "" : "S"}`, "HOME MATCH");
  }, [stadium, otherClub, days]);
  useEffect(() => {
    const back = () => { if (!document.hidden) void reload(); }; // a fan may have bought in the other tab
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && fan) open(null); };
    addEventListener("visibilitychange", back); addEventListener("focus", back); addEventListener("keydown", key);
    return () => { removeEventListener("visibilitychange", back); removeEventListener("focus", back); removeEventListener("keydown", key); };
  }, [reload, open, fan]);

  const waiting = queue.rows.filter((r) => r.status === "Pending"), total = useMemo(() => queue.rows.reduce((n, r) => n + r.ids.length, 0), [queue.rows]);
  const next = () => open((queue.rows.find((r) => r.fan !== fan && r.status === "Pending") ?? queue.rows.find((r) => r.fan !== fan && r.status === "Sales"))?.fan ?? null);

  function sent(r: ReviewRow) {
    const place = placeOf(r.fan);
    if (place) stadium?.wave(place);
    if (!flying() || r.status !== "Approved") return;
    // The offer leaves the ticket and lands in the fan's message.
    const from = document.querySelector(".ticket")?.getBoundingClientRect(), to = document.querySelector(".message")?.getBoundingClientRect();
    if (!from || !to) return;
    const chip = document.createElement("div");
    chip.className = "flying-chip"; document.body.append(chip);
    const x = from.left + from.width / 2, y = from.top + from.height / 2, x2 = to.left + to.width / 2, y2 = to.top + 34;
    chip.animate([
      { transform: `translate(${x}px, ${y}px) scale(.4) rotate(0deg)`, opacity: 0 },
      { transform: `translate(${from.left - 90}px, ${y - 10}px) scale(1.15) rotate(-16deg)`, opacity: 1, offset: 0.42 },
      { transform: `translate(${to.left + 30}px, ${y2}px) scale(.8) rotate(5deg)`, opacity: 1, offset: 0.86 },
      { transform: `translate(${x2}px, ${y2}px) scale(.2) rotate(0deg)`, opacity: 0 },
    ], { duration: 1250, delay: 380, easing: "cubic-bezier(.5,0,.2,1)", fill: "both" }).finished.finally(() => chip.remove());
  }

  const block = hover && sections[hover.tier], inSection = hover ? queue.rows.filter((r) => r.latest.section === tiers.find((t) => t.tier === hover.tier)!.name && !r.bought && r.latest.days > 0) : [];
  return (
    <div className={`app${row ? " focused" : ""}${focus ? " no-intro" : ""}`}>
      <Stage sold={soldShares} photos={photos} opening={!focus} onReady={setStadium} onFail={(reason) => router.replace(`/list?why=${/webgl/i.test(reason) ? "no3d" : "error"}`)}
        onPick={(p) => { const hit = queue.rows.find((r) => placeOf(r.fan) === p); if (hit) open(hit.fan); }}
        onHover={(hit, x, y) => {
          setHover((old) => (old?.block === hit?.block ? old : hit));
          if (card.current) card.current.style.transform = `translate(${Math.min(x + 22, innerWidth - 290)}px, ${Math.max(80, y - 30)}px)`;
        }}
        onFrame={(points) => { for (const id of Object.keys(points) as PlaceId[]) { const tag = tags.current[id]; if (tag) tag.style.transform = `translate(${points[id].x.toFixed(1)}px, ${points[id].y.toFixed(1)}px) translate(-50%, -100%)`; } }} />
      <div className="shade" aria-hidden="true" />
      <Header here="stadium" stopped={queue.stopped} />

      <div className="tags">{queue.rows.map((r) => { const p = placeOf(r.fan); return p ? <button key={r.fan} ref={(el) => { tags.current[p] = el; }} className={`tag tone-${toneOf(r)}`} tabIndex={-1} aria-hidden="true" onClick={() => open(r.fan)}><b>{money(r.latest.value ?? 0)}</b>{count(r.latest.seats ?? 0, "seat")}</button> : null; })}</div>
      <div ref={card} className={`hover-card${hover && !row ? " on" : ""}`} aria-hidden="true">{hover && block ? <>
        <p className="block">Block {hover.tier === "club" ? `C${hover.block}` : hover.block}, {tiers.find((t) => t.tier === hover.tier)!.name}</p>
        <p className="big">{block.sold}% sold</p><p>for the home match in {block.days} days</p>
        <p className="carts">{inSection.length ? `${count(inSection.length, "fan")} left ${money(inSection.reduce((n, r) => n + (r.latest.value ?? 0), 0))} in this section` : "No carts left in this section"}</p></> : null}</div>

      <main>
        <div className="hero" inert={Boolean(row)}>
          <h1>Someone almost sat here.</h1>
          <p>{inWords(queue.rows.length)} fans left {inWords(total).toLowerCase()} carts this week. Pick a light, sit where they were going to sit, then decide what to send. {waiting.length ? `${inWords(waiting.length)} ${waiting.length === 1 ? "is" : "are"} ready for you now.` : "Nothing is waiting for you."}</p>
        </div>
        {row ? <Panel row={row} api={api} shown={seated === row.fan} viewNote={otherClub ? "This cart is for another club, so you are looking at its ground, not the Seawolves stadium." : undefined} onSent={sent} onNext={next} onClose={() => open(null)} /> : null}
        <div className="dock">
          {api.error && !row ? <p className="error" role="alert">{api.error}</p> : null}
          <Clock hours={queue.clock} onChange={api.setClock} />
          <ul className="rail">{queue.rows.map((r) => (
            <li key={r.fan}><button className={`stub tone-${toneOf(r)}`} aria-pressed={r.fan === fan} onClick={() => open(r.fan === fan ? null : r.fan)}>
              <span className="stub-fan">{r.fan}</span><span className="stub-value">{money(r.latest.value ?? 0)}</span>
              <span className="stub-section">{count(r.latest.seats ?? 0, "seat")}, {r.latest.section}</span><span className="stub-state">{standing(r)}</span>
            </button></li>))}</ul>
          <p className="fine">Sample data. Concept stadium: the data names a section, so exact seats are illustrative.</p>
        </div>
      </main>
    </div>
  );
}

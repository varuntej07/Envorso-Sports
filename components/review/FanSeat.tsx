"use client";
import { useEffect, useState } from "react";
import type { SeatPass } from "../../server/reviews.ts";
import type { Stadium } from "../stadium/scene.ts";
import { Stage } from "../stadium/Stage.tsx";
import type { Tier } from "../../lib/places.ts";
import { post } from "../../lib/post.ts";
import { count, money } from "../../lib/text.ts";

/** What the fan's link opens: the view, the seats and one button. Its imports reach the fan's browser, so none may lead to the sample or the rules. */
export function FanSeat({ token, initial, photos, sold }: { token: string; initial: SeatPass; photos: Record<string, string>; sold: Record<Tier, number> }) {
  const [pass, setPass] = useState(initial), [stadium, setStadium] = useState<Stadium | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState(""), [flat, setFlat] = useState(false);
  const place = pass.place ?? "lowerCorner", bought = pass.state === "bought", price = pass.value * (1 - pass.percent / 100), days = count(pass.days, "day");
  useEffect(() => {
    if (!stadium) return;
    stadium.setBoard(pass.days > 0 ? `IN ${pass.days} DAY${pass.days === 1 ? "" : "S"}` : "FULL TIME", "HOME MATCH");
    stadium.setShift(0, innerWidth < 860 ? 0.16 : 0.06);
    stadium.go({ kind: "seat", place, sitting: true });
  }, [stadium, place, pass.days]);
  useEffect(() => { if (stadium) stadium.setMarker(place, bought ? "done" : "wait", false); }, [stadium, place, bought]);
  const buy = async () => {
    setBusy(true); setError("");
    try {
      setPass(await post<SeatPass>(`/api/seat/${token}`)); stadium?.wave(place);
    } catch (e) { setError(e instanceof Error ? e.message : "The purchase did not go through."); }
    setBusy(false);
  };
  return (
    <div className={`app fan${flat ? " flat" : ""}`}>
      {flat ? null : <Stage sold={sold} photos={photos} opening={false} onReady={setStadium} onFail={() => setFlat(true)} onPick={() => undefined} onHover={() => undefined} onFrame={() => undefined} />}
      <div className="shade" aria-hidden="true" />
      <header className="top"><p className="mark">Seattle Seawolves</p></header>
      <main className={`offer${bought ? " flipped" : ""}`}>
        <div className="offer-turn">
          <div className="offer-face front" inert={bought}>
            <div><h1>This is your side of the pitch.</h1>
              <p>{count(pass.seats, "seat")} in the {pass.section}, home match in {days}. {flat ? "The 3D view could not start on this device." : "Drag to look around."}</p>
              {pass.merch ? <p>You can add club shop items to the same order.</p> : null}
              {pass.code ? <p className="code">Your code <b>{pass.code}</b> takes {pass.percent}% off. It works once.</p> : null}</div>
            <div className="buy">{pass.state === "over" ? <p>This match has been played.</p> : <button className="primary" disabled={busy || bought} onClick={buy}>{busy ? "Buying" : `Buy ${count(pass.seats, "ticket")} for ${money(price)}`}</button>}
              {error ? <p className="error" role="alert">{error}</p> : null}<p className="fine">Demo checkout, nothing is charged. This view is close to your section, not an exact seat.</p></div>
          </div>
          <div className="offer-face back" inert={!bought}><div><h1>You&apos;re in.</h1><p>{count(pass.seats, "ticket")}, {pass.section}. See you in {days}.</p></div><div className="buy"><p>Paid {money(price)}</p><p className="fine">Demo checkout, nothing was charged.</p></div></div>
        </div>
      </main>
    </div>
  );
}

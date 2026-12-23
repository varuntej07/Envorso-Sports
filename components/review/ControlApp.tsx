"use client";
import { useState } from "react";
import { offerName } from "../../engine/evaluate.ts";
import type { Control, Setting } from "../../server/reviews.ts";
import { Header } from "./Header.tsx";
import { post } from "../../lib/post.ts";
import { count } from "../../lib/text.ts";
import { by } from "./words.ts";

const steps = [["proposal_shown", "Offers suggested"], ["review_opened", "Reviews opened"], ["approved", "Approved"], ["send_accepted", "Sent"], ["seat_opened", "Links opened"], ["bought", "Bought"]] as const;
const plain: Record<string, string> = {
  too_soon: "Too soon after they left", match_over: "Match already played", club_not_live: "Club not live", season_pass: "Season pass, goes to sales", already_bought: "Already bought", sold_out: "Sold out", no_channel: "No agreed channel",
  duplicate: "Already messaged about this match", too_often: "Messaged in the last 7 days", stopped: "Sending was stopped", changed: "Offer changed while open", copy_check: "Wording failed the check", invalid_offer: "Offer not allowed", already_done: "Already reviewed",
  unknown_fan: "Fan not in the queue", not_a_call: "Not a season-pass holder", no_reason: "No reason given",
  failed_check: "Wording failed the check", timeout: "Claude was too slow", auth: "Claude key or sign-in refused", rate_limit: "Claude rate limited", api_error: "Claude error", incomplete: "Claude stopped early", not_json: "Unreadable reply", offer: "Offer or channel", wording: "Wording", stadium: "From the stadium", list: "From the list",
};
const groups = [["held", "Held back by a rule"], ["send_refused", "Refused at the last check"], ["send_failed", "Provider failures"], ["send_unconfirmed", "No clear answer from the provider"], ["action_refused", "Other actions refused"], ["rejected", "Rejected by a person"], ["edited", "Edited by a person"], ["review_opened", "Where reviews were opened"], ["copy_fallback", "Claude wording not used"]] as const;
/** Counted without a reason, because there is only one way each can happen. */
const also = [["handed_to_sales", "Handed to the salesperson"], ["copy_claude", "Wording written by Claude"]] as const;

export function ControlApp({ initial }: { initial: Control }) {
  const [data, setData] = useState(initial), [error, setError] = useState(""), [sure, setSure] = useState(false);
  const change = async (setting: Setting) => {
    setError("");
    try {
      setData((await post<{ control: Control }>("/api/control", setting)).control); setSure(false);
    } catch (e) { setError(e instanceof Error ? e.message : "The change was not saved."); }
  };
  const shown = groups.filter(([id]) => data.reasons[id]), others = also.filter(([id]) => data.counts[id]);
  return (
    <div className="plain">
      <Header here="control" stopped={data.stopped} />
      <main className="control-page">
        <section className={`switch${data.stopped ? " off" : ""}`}>
          <div><h1>{data.stopped ? "Sending is stopped" : "Sending is on"}</h1><p>{data.stopped ? "Approvals are refused until you turn it back on." : "Approved offers go out straight away. This stops every send at once."}</p></div>
          <button className={data.stopped ? "primary" : "danger"} onClick={() => change({ set: "stopped", on: !data.stopped })}>{data.stopped ? "Resume sending" : "Stop all sending"}</button>
        </section>
        {error ? <p className="error" role="alert">{error}</p> : null}
        {data.stuck ? <p className="error" role="alert">{count(data.stuck, "message")} started but never confirmed. Check with the provider before contacting that fan again.</p> : null}
        <section><h2>From suggestion to ticket</h2>
          <ol className="funnel">{steps.map(([id, name]) => <li key={id}><b>{data.counts[id] ?? 0}</b><span>{name}</span></li>)}</ol></section>
        <section className="reasons"><h2>What was stopped, and why</h2>
          {shown.length || others.length ? <div>{shown.map(([id, name]) => <dl key={id}><dt>{name}</dt>{Object.entries(data.reasons[id]).map(([reason, n]) => <dd key={reason}><span>{plain[reason] ?? reason}</span><b>{n}</b></dd>)}</dl>)}{others.length ? <dl><dt>Also counted</dt>{others.map(([id, name]) => <dd key={id}><span>{name}</span><b>{data.counts[id]}</b></dd>)}</dl> : null}</div> : <p>Nothing yet. Open the stadium and the rules start counting.</p>}</section>
        <section><h2>Every message</h2>
          {data.sends.length ? <div className="scroll"><table><thead><tr><th>Fan</th><th>Offer</th><th>Channel</th><th>Result</th><th>Receipt</th><th>Then</th></tr></thead><tbody>
            {data.sends.map((s) => <tr key={s.token}><td><b>{s.fan}</b></td><td>{offerName(s.offer)}</td><td>{by(s.channel)}</td><td className={`result ${s.status}`}>{s.status === "accepted" ? "Accepted" : s.status === "failed" ? "Failed, not retried" : "Not confirmed"}</td><td>{s.receipt ?? s.error ?? "Waiting"}</td><td>{s.bought ? "Bought" : s.status === "accepted" ? "No purchase yet" : ""}</td></tr>)}
          </tbody></table></div> : <p>No messages yet.</p>}</section>
        <section className="demo"><h2>For the demo</h2>
          <label><input type="checkbox" checked={data.failNext} onChange={(e) => change({ set: "failNext", on: e.target.checked })} /><span>Make the next send fail<em>Shows what the marketer sees when the provider is down.</em></span></label>
          <p>Wording: {data.claude ? "drafted by Claude, then checked." : "standard templates. No Claude key is set."} Delivery is simulated.</p>
          {sure ? <div className="actions"><button className="danger" onClick={() => change({ set: "reset" })}>Clear all reviews and sends</button><button onClick={() => setSure(false)}>Keep them</button></div> : <button onClick={() => setSure(true)}>Start the demo over</button>}</section>
      </main>
    </div>
  );
}

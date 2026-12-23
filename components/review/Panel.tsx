"use client";
import { useEffect, useRef, useState } from "react";
import type { Draft } from "../../engine/evaluate.ts";
import { checkCopy, finished, offerLine, template } from "../../engine/message.ts";
import { policy } from "../../engine/policy.ts";
import { count } from "../../lib/text.ts";
import type { ReviewRow } from "../../server/reviews.ts";
import { Ticket } from "./Ticket.tsx";
import type { QueueApi } from "./useQueue.ts";
import { by, proposal, protectedYield, unconfirmed } from "./words.ts";

const reasons = ["Wrong fan", "Wrong offer", "Wrong time", "Wording"];

function Message({ row, delivered }: { row: ReviewRow; delivered: boolean }) {
  const copy = row.sent?.copy ?? finished(row.copy, row.draft), push = (row.sent?.channel ?? row.draft.channel) === "Push";
  return (
    <figure className={`message ${push ? "push" : "email"}${delivered ? " delivered" : ""}`}>
      {push ? (
        <div className="push-card"><i aria-hidden="true" /><div><p className="from">Seawolves app<span>now</span></p><p className="subject">{copy.subject}</p><p>{copy.body}</p></div></div>
      ) : (
        <div className="email-card"><p className="from">Seattle Seawolves</p><p className="subject">{copy.subject}</p><p>{copy.body}</p><span className="fake-button">See the view</span></div>
      )}
      <figcaption>{unconfirmed(row) ? "This is what was handed to the provider." : delivered ? "Exactly what went out." : `${row.copy.note}${row.draft.percent ? " The real code is made when you approve." : ""}`}</figcaption>
    </figure>
  );
}

function Editor({ row, api, close }: { row: ReviewRow; api: QueueApi; close(): void }) {
  const [draft, setDraft] = useState<Draft>(row.draft), [copy, setCopy] = useState({ subject: row.copy.subject, body: row.copy.body });
  const change = (next: Draft) => { if (next.channel !== draft.channel) setCopy(next.channel === row.copy.channel ? { subject: row.copy.subject, body: row.copy.body } : template(row, next.channel)); setDraft(next); };
  const problems = checkCopy(copy, row, draft), line = Number.isNaN(draft.percent) ? "" : offerLine(draft);
  const badPercent = row.couponAllowed && draft.percent !== 0 && !(Number.isInteger(draft.percent) && draft.percent >= 1 && draft.percent <= policy.maxDiscount);
  const kind = draft.percent !== 0 ? "code" : draft.merch ? "shop" : "full";
  return (
    <form className="editor" onSubmit={async (e) => { e.preventDefault(); if (await api.act({ action: "save", key: row.key, draft, copy })) close(); }}>
      <fieldset><legend>Channel</legend>
        {(["Email", "Push"] as const).map((c) => <label key={c} className={row.channels.includes(c) ? "" : "off"}><input type="radio" name="channel" checked={draft.channel === c} disabled={!row.channels.includes(c)} onChange={() => change({ ...draft, channel: c })} /><span>{c}{row.channels.includes(c) ? null : <em>This fan has not agreed to {by(c)}.</em>}</span></label>)}
      </fieldset>
      <fieldset><legend>Offer</legend>
        <label><input type="radio" name="offer" checked={kind === "full"} onChange={() => change({ channel: draft.channel, percent: 0 })} /><span>Full price</span></label>
        <label className={row.merchAllowed ? "" : "off"}><input type="radio" name="offer" checked={kind === "shop"} disabled={!row.merchAllowed} onChange={() => change({ channel: draft.channel, percent: 0, merch: true })} /><span>Full price with a shop add-on{row.merchAllowed ? null : <em>No known shop purchases.</em>}</span></label>
        <label className={row.couponAllowed ? "" : "off"}><input type="radio" name="offer" checked={kind === "code"} disabled={!row.couponAllowed} onChange={() => change({ channel: draft.channel, percent: policy.discount })} /><span>Single-use code{row.couponAllowed ? null : <em>Only for first-time buyers in sections under {policy.lowSellThrough}% sold.</em>}</span></label>
        {kind === "code" ? <label className="percent">Percent off, {policy.maxDiscount} at most<input type="number" min={1} max={policy.maxDiscount} required value={Number.isNaN(draft.percent) ? "" : draft.percent} onChange={(e) => change({ ...draft, percent: e.target.value === "" ? NaN : Number(e.target.value) })} /></label> : null}
      </fieldset>
      <label className="field">Title<input value={copy.subject} onChange={(e) => setCopy({ ...copy, subject: e.target.value })} /></label>
      <label className="field">Message<textarea rows={4} value={copy.body} onChange={(e) => setCopy({ ...copy, body: e.target.value })} /></label>
      {line ? <p className="locked"><b>Added after your words</b>{line}</p> : null}
      <ul className="problems" aria-live="polite">{(badPercent ? [`Enter a whole discount from 1 to ${policy.maxDiscount}.`] : problems).map((p) => <li key={p}>{p}</li>)}</ul>
      <div className="actions"><button className="primary" disabled={api.busy || badPercent || problems.length > 0}>Save changes</button><button type="button" onClick={close}>Cancel</button></div>
    </form>
  );
}

/** While not "shown" it is mounted but out of reach, so the wording can be asked for during the camera's flight. */
export function Panel({ row, api, shown = true, viewNote, onSent, onNext, onClose }: { row: ReviewRow; api: QueueApi; shown?: boolean; viewNote?: string; onSent?(row: ReviewRow): void; onNext?: () => void; onClose?: () => void }) {
  const [mode, setMode] = useState<"read" | "edit" | "reject">("read");
  const done = ["Approved", "Called"].includes(row.status), heading = useRef<HTMLHeadingElement>(null);
  const { title, why } = proposal(row), saved = protectedYield(row);
  const { act } = api;
  useEffect(() => setMode("read"), [row.key]);
  useEffect(() => { if (shown) heading.current?.focus({ preventScroll: true }); }, [row.key, shown]);
  // Ask for wording when a person opens the offer. Approving never waits on a model.
  useEffect(() => { if (row.claude && row.status === "Pending" && row.copy.note === "Standard template.") void act({ action: "write", key: row.key }); }, [act, row.claude, row.status, row.copy.note, row.key]);

  const approve = async () => {
    const next = await act({ action: "approve", key: row.key, seen: { subject: row.copy.subject, body: row.copy.body, draft: row.draft } });
    if (next?.status === "Approved") onSent?.(next);
  };
  const call = async () => { const next = await act({ action: "call", key: row.key }); if (next?.status === "Called") onSent?.(next); };
  return (
    <section className={`panel${shown ? "" : " in-flight"}`} inert={!shown} aria-label={`Review for ${row.fan}`}>
      {onClose ? <button className="close" onClick={onClose}>Back to the stadium</button> : null}
      <Ticket key={row.key} row={row} flipped={done} />
      <h2 ref={heading} tabIndex={-1}>{title}</h2>
      <p className="why">{why}</p>
      {viewNote ? <p className="why">{viewNote}</p> : null}
      {saved ? <p className="saved">{saved}</p> : null}
      {row.status === "Pending" && row.proposal.next && row.draft.percent === 0 ? <p className="next">If the seats are still open in {count(row.proposal.next.inHours, "hour")}, this becomes {row.proposal.next.change}.</p> : null}
      {row.holdCode === "too_soon" ? <p className="next">Then the engine will suggest: {proposal({ ...row, status: "Pending", reason: row.proposal.reason }).title.toLowerCase()}.</p> : null}

      {mode === "edit" && row.status === "Pending" ? <Editor row={row} api={api} close={() => setMode("read")} /> : (
        <>
          {row.status === "Pending" || row.status === "Approved" ? <Message row={row} delivered={row.status === "Approved" && !unconfirmed(row)} /> : null}
          {api.error || (row.status === "Pending" && row.lastError) ? <p className="error" role="alert">{api.error || row.lastError}</p> : null}
          {row.status === "Pending" && mode === "read" ? <div className="actions">
            <button className="primary" disabled={api.busy} onClick={approve}>{api.busy ? "Sending" : "Approve and send"}</button>
            <button disabled={api.busy} onClick={() => setMode("edit")}>Edit</button>
            <button disabled={api.busy} onClick={() => setMode("reject")}>Reject</button>
          </div> : null}
          {row.status === "Pending" && mode === "reject" ? <div className="actions reject"><p>What was wrong?</p>
            {reasons.map((r) => <button key={r} disabled={api.busy} onClick={() => act({ action: "reject", key: row.key, reason: r })}>{r}</button>)}
            <button className="quiet" onClick={() => setMode("read")}>Keep it</button></div> : null}
          {row.status === "Sales" ? <div className="actions"><button className="primary" disabled={api.busy} onClick={call}>Hand to the salesperson</button></div> : null}
          {row.sent ? <div className="actions"><a className="button primary" href={`/seat/${row.sent.token}`} target="_blank" rel="noreferrer">Open the fan&apos;s link</a>{onNext ? <button onClick={onNext}>Next fan</button> : null}</div>
            : ["Called", "Rejected"].includes(row.status) && onNext ? <div className="actions"><button onClick={onNext}>Next fan</button></div> : null}
        </>
      )}
      <details className="checks" open={row.status === "Held"} key={`${row.key}${row.status}`}>
        <summary>{row.bought ? "Why they will not be messaged again" : row.hold ? "What stopped it" : "Seven checks passed"}</summary>
        <ul>{row.checks.map((c) => <li key={c.code} className={c.ok ? "ok" : c.code === row.holdCode ? "stop" : "also"}><span>{c.label}</span><b>{c.seen}</b></li>)}</ul>
      </details>
    </section>
  );
}

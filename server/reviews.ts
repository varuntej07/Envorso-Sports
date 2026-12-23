import { randomBytes, randomUUID } from "node:crypto";
import { carts } from "../data/carts.ts";
import { advance, evaluate, validate } from "../engine/evaluate.ts";
import type { Decision, Draft } from "../engine/evaluate.ts";
import { checkCopy, finished } from "../engine/message.ts";
import type { Copy } from "../engine/message.ts";
import { policy } from "../engine/policy.ts";
import { placeOf } from "../lib/cart-places.ts";
import type { PlaceId } from "../lib/places.ts";
import { claudeCopy, CopyFallback, draftId, hasClaude, templateCopy } from "./copy.ts";
import { deliver, NotAccepted, providerLimit } from "./providers.ts";
import { fresh, log, read, update } from "./store.ts";
import type { SavedCopy, Send, State } from "./store.ts";

/** A rule said no. Shown to the person as written, and counted by code. */
export class Refusal extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}

/** The provider may already have the message, so nobody may be told that nothing was sent. */
export class Unconfirmed extends Error {}

export type RowStatus = "Pending" | "Held" | "Sales" | "Approved" | "Rejected" | "Called";
export interface ReviewRow extends Decision {
  status: RowStatus; copy: SavedCopy; bought: boolean; claude: boolean;
  rejectReason?: string; lastError?: string;
  sent?: Pick<Send, "token" | "channel" | "copy" | "code" | "receipt" | "hour" | "status">;
}
export interface Queue { clock: number; stopped: boolean; rows: ReviewRow[] }

const decide = (state: State) => evaluate(advance(carts, state.clock), new Set(state.purchases));

function join(row: Decision, state: State): ReviewRow {
  const review = state.reviews[row.key];
  const final = review && review.status !== "Pending" ? review.status : undefined;
  const draft = review?.draft ?? row.draft;
  // Saved wording stays while it is still true. After a day, "18 days" is not.
  const kept = review?.copy, fits = final || (kept?.channel === draft.channel && !checkCopy(kept, row, draft).length);
  const copy = kept && fits ? kept : templateCopy(row, draft.channel, kept?.source === "marketer" ? "Standard template. Your earlier wording no longer fits." : "Standard template.");
  const send = state.sends.findLast((s) => s.key === row.key && s.status !== "failed");
  return {
    ...row, draft, copy, bought: state.purchases.includes(row.key), claude: hasClaude(),
    status: final ?? (row.route === "message" ? "Pending" : row.route === "sales" ? "Sales" : "Held"),
    ...(review?.rejectReason ? { rejectReason: review.rejectReason } : {}),
    ...(review?.lastError ? { lastError: review.lastError } : {}),
    ...(send ? { sent: { token: send.token, channel: send.channel, copy: send.copy, code: send.code, receipt: send.receipt, hour: send.hour, status: send.status } } : {}),
  };
}

const queueOf = (state: State): Queue => ({ clock: state.clock, stopped: state.stopped, rows: decide(state).map((row) => join(row, state)) });

export function queue(): Queue {
  const state = read();
  const result = queueOf(state);
  // Count each decision the first time a person could have seen it.
  const mark = (r: ReviewRow) => `${r.key}|${r.status === "Held" || r.status === "Sales" ? r.holdCode : draftId(r.draft)}`;
  if (result.rows.some((r) => !state.shown.includes(mark(r)))) update((s) => {
    for (const row of queueOf(s).rows) {
      if (s.shown.includes(mark(row))) continue;
      s.shown.push(mark(row));
      if (row.status === "Pending") log(s, "proposal_shown", row.key);
      else if (row.status === "Held" || row.status === "Sales") log(s, "held", row.key, row.holdCode);
    }
  });
  return result;
}

function open(state: State, key: string): ReviewRow {
  const row = decide(state).find((r) => r.key === key);
  if (!row) throw new Refusal("unknown_fan", "That fan is not in the queue.");
  const joined = join(row, state);
  if (["Approved", "Rejected", "Called"].includes(joined.status)) throw new Refusal("already_done", "This review is already complete.");
  return joined;
}

function mustBeValid(row: Decision, draft: Draft) {
  if (row.hold) throw new Refusal(row.holdCode ?? "held", row.hold);
  try { validate(row, draft); } catch (error) { throw new Refusal("invalid_offer", (error as Error).message); }
}
function mustReadWell(copy: Copy, row: Decision, draft: Draft) {
  const problems = checkCopy(copy, row, draft);
  if (problems.length) throw new Refusal("copy_check", problems.join(" "));
}

export type Action =
  | { action: "open"; key: string; from: "stadium" | "list" }
  | { action: "write"; key: string }
  | { action: "save"; key: string; draft: Draft; copy?: Copy }
  | { action: "approve"; key: string; seen: Copy & { draft: Draft } }
  | { action: "reject"; key: string; reason: string }
  | { action: "call"; key: string };

const cleanDraft = (d: Draft): Draft => ({ channel: d.channel, percent: d.percent, ...(d.merch ? { merch: true } : {}) });

export async function act(input: Action): Promise<Queue> {
  try {
    switch (input.action) {
      case "open": update((s) => {
        if (!decide(s).some((r) => r.key === input.key)) throw new Refusal("unknown_fan", "That fan is not in the queue.");
        log(s, "review_opened", input.key, input.from === "list" ? "list" : "stadium");
      }); break;
      case "write": await draftWithClaude(input.key); break;
      case "save": update((s) => {
        const row = open(s, input.key), draft = cleanDraft(input.draft);
        mustBeValid(row, draft);
        const newOffer = draftId(draft) !== draftId(row.draft);
        const base = draft.channel === row.copy.channel ? row.copy : templateCopy(row, draft.channel, "Standard template.");
        const typed = input.copy && (input.copy.subject !== base.subject || input.copy.body !== base.body);
        if (!newOffer && !typed) return;
        const copy: SavedCopy = typed ? { subject: input.copy!.subject, body: input.copy!.body, source: "marketer", note: "Edited by you, then checked.", channel: draft.channel } : base;
        mustReadWell(copy, row, draft);
        // Only an offer a person chose is held. New wording alone leaves the offer to the engine.
        const chosen = newOffer ? draft : s.reviews[input.key]?.draft, engine = decide(s).find((r) => r.key === input.key)!.draft;
        s.reviews[input.key] = { status: "Pending", copy, ...(chosen && draftId(chosen) !== draftId(engine) ? { draft: chosen } : {}) };
        if (newOffer) log(s, "edited", input.key, "offer");
        if (typed) log(s, "edited", input.key, "wording");
      }); break;
      case "approve": await approve(input.key, input.seen); break;
      case "reject": update((s) => {
        const row = open(s, input.key);
        if (row.route !== "message") throw new Refusal(row.holdCode ?? "held", row.hold);
        const reason = String(input.reason ?? "").trim().slice(0, 80);
        if (!reason) throw new Refusal("no_reason", "Pick a reason, so the rules can be corrected.");
        s.reviews[input.key] = { status: "Rejected", draft: row.draft, copy: row.copy, rejectReason: reason };
        log(s, "rejected", input.key, reason);
      }); break;
      case "call": update((s) => {
        const row = open(s, input.key);
        if (row.route !== "sales") throw new Refusal("not_a_call", "Only season-pass holders go to the salesperson.");
        s.reviews[input.key] = { status: "Called" };
        log(s, "handed_to_sales", input.key);
      }); break;
      default: throw new Refusal("unknown_action", "That action does not exist.");
    }
  } catch (error) {
    if (error instanceof Refusal) update((s) => log(s, input.action === "approve" ? "send_refused" : "action_refused", input.key, error.code));
    throw error;
  }
  try { return queue(); }
  catch (cause) {
    if (input.action !== "approve") throw cause;
    throw new Unconfirmed(`Your approval was handled, but the list could not be loaded again. The control page shows whether it went out. ${(cause as Error).message}`, { cause });
  }
}

async function draftWithClaude(key: string) {
  const row = open(read(), key);
  if (row.route !== "message" || !hasClaude() || row.copy.source !== "template") return;
  let copy: SavedCopy;
  try { copy = await claudeCopy(row, row.draft); }
  catch (error) {
    if (!(error instanceof CopyFallback)) throw error;
    copy = templateCopy(row, row.draft.channel, `Standard template. ${error.message}`);
    update((s) => log(s, "copy_fallback", key, error.code));
  }
  update((s) => {
    const now = open(s, key);
    // A person may have changed the channel or the words while Claude was writing. Theirs win.
    if (now.draft.channel !== copy.channel || now.copy.source !== "template") return;
    s.reviews[key] = { ...s.reviews[key], status: "Pending", copy };
    if (copy.source === "claude") log(s, "copy_claude", key);
  });
}

async function approve(key: string, seen: Copy & { draft: Draft }) {
  const { send, fail, before } = update((s) => {
    if (s.stopped) throw new Refusal("stopped", "Sending is stopped on the control page. Nothing went out.");
    const row = open(s, key);
    // Checked again here, at the last moment, not when the page was loaded.
    mustBeValid(row, row.draft);
    if (!seen || draftId(seen.draft) !== draftId(row.draft) || seen.subject !== row.copy.subject || seen.body !== row.copy.body) {
      throw new Refusal("changed", "This offer changed after you opened it. Read it again, then approve.");
    }
    mustReadWell(row.copy, row, row.draft);
    const earlier = s.sends.filter((x) => x.status !== "failed" && x.team === row.latest.team && x.fan === row.fan);
    if (earlier.some((x) => x.key === key)) throw new Refusal("duplicate", "This fan already got a message about this match.");
    if (earlier.some((x) => s.clock - x.hour < policy.messageGapHours)) throw new Refusal("too_often", "This fan got a message in the last 7 days.");
    const code = row.draft.percent ? `SEA-${randomBytes(5).toString("hex").toUpperCase()}` : undefined;
    if (code) s.codes.push({ code, percent: row.draft.percent, key, state: "active" });
    const send: Send = {
      id: randomUUID(), token: randomBytes(16).toString("base64url"), key, team: row.latest.team, fan: row.fan, trigger: row.trigger,
      channel: row.draft.channel, draft: row.draft, copy: finished(row.copy, row.draft, code), code, hour: s.clock, at: new Date().toISOString(), status: "sending",
    };
    s.sends.push(send);
    const before = s.reviews[key];
    s.reviews[key] = { status: "Approved", draft: row.draft, copy: row.copy };
    log(s, "approved", key, draftId(row.draft));
    const fail = s.failNext;
    s.failNext = false;
    return { send, fail, before };
  });
  let receipt: string;
  const limit = AbortSignal.timeout(providerLimit);
  try { receipt = await deliver(send, fail, limit); }
  catch (error) {
    const message = error instanceof NotAccepted || !limit.aborted ? (error as Error).message : `No answer within ${providerLimit / 1000} seconds.`;
    if (!(error instanceof NotAccepted)) {
      settle("The provider gave no clear answer", (s) => { s.sends.find((x) => x.id === send.id)!.error = message; log(s, "send_unconfirmed", key, message); });
      throw new Unconfirmed(`The provider gave no clear answer, so this message may have gone out. ${stuck} ${message}`, { cause: error });
    }
    settle("The provider did not accept this message", (s) => {
      Object.assign(s.sends.find((x) => x.id === send.id)!, { status: "failed", error: message });
      for (const c of s.codes) if (c.code === send.code) c.state = "void";
      // Back to what was saved before, so a failure never freezes an offer the engine would have changed later.
      s.reviews[key] = { ...before, status: "Pending", lastError: `Not sent. ${message} Nothing is retried on its own.` };
      log(s, "send_failed", key, message);
    });
    return;
  }
  settle("The provider accepted this message", (s) => {
    Object.assign(s.sends.find((x) => x.id === send.id)!, { status: "accepted", receipt });
    log(s, "send_accepted", key, send.channel);
  });
}

const stuck = "It will not be sent again. Check with the provider before contacting this fan.";
/** Save the provider's answer. If that fails the send stays "sending", which blocks another one and shows on the control page. */
function settle(answer: string, change: (state: State) => void) {
  try { update(change); }
  catch (cause) { throw new Unconfirmed(`${answer}, but that could not be saved. ${stuck} ${(cause as Error).message}`, { cause }); }
}

export interface Control {
  clock: number; stopped: boolean; failNext: boolean; claude: boolean;
  counts: Record<string, number>; reasons: Record<string, Record<string, number>>;
  sends: (Pick<Send, "fan" | "channel" | "status" | "receipt" | "error" | "at" | "hour" | "token"> & { offer: Draft; bought: boolean })[];
  stuck: number;
}
export function control(): Control {
  const s = read();
  const counts: Control["counts"] = {}, reasons: Control["reasons"] = {};
  for (const e of s.events) {
    counts[e.name] = (counts[e.name] ?? 0) + 1;
    if (e.detail) (reasons[e.name] ??= {})[e.detail] = (reasons[e.name][e.detail] ?? 0) + 1;
  }
  return {
    clock: s.clock, stopped: s.stopped, failNext: s.failNext, claude: hasClaude(), counts, reasons,
    stuck: s.sends.filter((x) => x.status === "sending").length,
    sends: s.sends.map(({ fan, channel, status, receipt, error, at, hour, token, draft, key }) => ({ fan, channel, status, receipt, error, at, hour, token, offer: draft, bought: s.purchases.includes(key) })).reverse(),
  };
}

export type Setting = { set: "clock"; hours: number } | { set: "stopped" | "failNext"; on: boolean } | { set: "reset" };
export function configure(input: Setting) {
  update((s) => {
    if (input.set === "reset") {
      if (s.sends.some((x) => x.status === "sending" && Date.now() - Date.parse(x.at) < providerLimit + 2_000)) throw new Refusal("sending", "A message is going out right now. Try again in ten seconds.");
      Object.assign(s, fresh(), { stopped: s.stopped }); // starting over never turns sending back on
      return;
    }
    if (input.set === "clock") {
      if (!Number.isInteger(input.hours) || input.hours < 0 || input.hours > 24) throw new Refusal("bad_clock", "The clock runs from 0 to 24 hours.");
      s.clock = input.hours; return;
    }
    if (input.set !== "stopped" && input.set !== "failNext") throw new Refusal("unknown_setting", "That setting does not exist.");
    s[input.set] = Boolean(input.on);
    if (input.set === "stopped") log(s, input.on ? "sending_stopped" : "sending_resumed");
  });
}

/** What a fan's link may show. No fan ID, history or internal reason ever leaves through here. */
export interface SeatPass {
  section: string; seats: number; value: number; percent: number; code?: string; merch: boolean;
  days: number; state: "open" | "bought" | "over"; place?: PlaceId;
}
/** An unconfirmed message may have arrived, so its link works too. */
const linked = (s: State, token: string) => s.sends.find((x) => x.token === token && x.status !== "failed");
function passOf(s: State, send: Send): SeatPass | undefined {
  const row = decide(s).find((r) => r.key === send.key);
  return row && {
    section: row.latest.section, seats: row.latest.seats ?? 1, value: row.latest.value ?? 0, percent: send.draft.percent, code: send.code,
    merch: Boolean(send.draft.merch), days: row.latest.days, place: placeOf(row.fan),
    state: s.purchases.includes(send.key) ? "bought" : row.latest.days <= 0 ? "over" : "open",
  };
}
export function seatPass(token: string, count = false): SeatPass | undefined {
  const s = read(), send = linked(s, token), pass = send && passOf(s, send);
  if (pass && count) update((x) => log(x, "seat_opened", send.key));
  return pass;
}
export function buy(token: string): SeatPass {
  return update((s) => {
    const send = linked(s, token);
    if (!send) throw new Refusal("bad_link", "This link is not valid.");
    if (s.purchases.includes(send.key)) throw new Refusal("already_bought", "You already have these tickets.");
    const row = decide(s).find((r) => r.key === send.key);
    if (!row || row.latest.days <= 0) throw new Refusal("match_over", "This match has been played.");
    if (send.code) {
      const code = s.codes.find((c) => c.code === send.code);
      if (code?.state !== "active") throw new Refusal("code_used", "This code has already been used.");
      code.state = "used";
    }
    s.purchases.push(send.key);
    log(s, "bought", send.key, send.channel);
    return passOf(s, send)!;
  });
}

import { count } from "../lib/text.ts";
import { policy } from "./policy.ts";
import { staleCart } from "./triggers.ts";

export type Channel = "Email" | "Push";
export type Draft = { channel: Channel; percent: number; merch?: boolean };

/** One thing a fan did that might deserve a message. A stale cart is the first kind. */
export interface Signal {
  trigger?: string;
  id: string; fan: string | null; emailMatch?: string; team: string; source: string; match: string;
  days: number; hours: number; section: string; sold: number | null; seats: number | null; value: number | null;
  lifetime: number | null; lastPurchase: string; shop: number | null; pass: boolean; email: boolean; push: boolean;
}

/** What a trigger recommends once the shared safety checks have run. */
export interface Proposal {
  percent: number; merch: boolean; couponAllowed: boolean; merchAllowed: boolean; reason: string;
  next?: { inHours: number; change: string };
}
export interface Trigger {
  id: string;
  waitHours: number;
  propose(latest: Signal, account: Signal | undefined): Proposal;
}

export type HoldCode =
  | "club_not_live" | "match_over" | "already_bought" | "sold_out" | "no_channel" | "season_pass" | "too_soon";
export interface Check { code: HoldCode; label: string; seen: string; ok: boolean; hold: string }

export function evaluate(signals: Signal[], purchased: ReadonlySet<string> = new Set(), triggers: Trigger[] = [staleCart]) {
  const groups = new Map<string, Signal[]>();
  for (const signal of signals) {
    // emailMatch is only ever the explicit guest-to-account link in the data.
    const key = [signal.team, signal.fan ?? signal.emailMatch ?? signal.id, signal.match].join("/");
    groups.set(key, [...(groups.get(key) ?? []), signal]);
  }
  return Array.from(groups, ([key, group]) => {
    const latest = group.reduce((a, b) => (a.hours <= b.hours ? a : b));
    const account = group.filter((s) => s.fan).sort((a, b) => a.hours - b.hours)[0];
    const fan = latest.fan ?? latest.emailMatch ?? "Unknown";
    const triggerId = latest.trigger ?? staleCart.id;
    const trigger = triggers.find((t) => t.id === triggerId);
    if (!trigger) throw Error(`Record ${latest.id} uses trigger "${triggerId}", which is not registered.`);

    // Consent has to be on the account and on the latest record. Unknown means no.
    const channels: Channel[] = [];
    if (account?.email && latest.email) channels.push("Email");
    if (account?.push && latest.push) channels.push("Push");

    // The order matters: the first failed check is the reason a person sees.
    const checks: Check[] = [
      { code: "club_not_live", label: "Club is live on win-back", ok: policy.liveClubs.includes(latest.team), seen: latest.team, hold: "This club has not launched win-back yet." },
      { code: "match_over", label: "Match is still ahead", ok: latest.days > 0, seen: latest.days > 0 ? `In ${count(latest.days, "day")}` : `Played ${count(-latest.days, "day")} ago`, hold: "The match is over, or it is today." },
      { code: "already_bought", label: "Has not bought for this match", ok: !purchased.has(key), seen: purchased.has(key) ? "Bought" : "No purchase", hold: "Fan already bought tickets for this match." },
      { code: "sold_out", label: "Section still has seats", ok: (latest.sold ?? 0) < 100, seen: latest.sold === null ? "Not tied to a section" : `${latest.sold}% sold`, hold: "Section sold out." },
      { code: "no_channel", label: "Fan agreed to a channel", ok: channels.length > 0, seen: channels.join(" and ") || "None confirmed", hold: "We cannot confirm who this is, or they have not agreed to be contacted." },
      { code: "season_pass", label: "No season pass to check first", ok: !account?.pass, seen: account?.pass ? "Holds a season pass" : "No pass", hold: "Season-pass coverage needs a staff check." },
      { code: "too_soon", label: `At least ${trigger.waitHours} hours since they left`, ok: latest.hours >= trigger.waitHours, seen: `${count(latest.hours, "hour")} ago`, hold: `Wait until ${trigger.waitHours} hours after they left.` },
    ];
    const failed = checks.find((c) => !c.ok);
    const hold = failed?.hold ?? "";
    const proposal = trigger.propose(latest, account);
    const channel = latest.source === "App" && channels.includes("Push") ? "Push" : channels[0];
    const draft: Draft = { channel, percent: proposal.percent, ...(proposal.merch ? { merch: true } : {}) };
    const readyIn = failed?.code === "too_soon" ? trigger.waitHours - latest.hours : 0;
    return {
      key, fan, trigger: triggerId, latest, ids: group.map((s) => s.id), channels, checks,
      hold, holdCode: failed?.code, readyIn,
      route: failed?.code === "season_pass" ? ("sales" as const) : hold ? ("hold" as const) : ("message" as const),
      reason: hold || proposal.reason, draft, proposal,
      couponAllowed: proposal.couponAllowed, merchAllowed: proposal.merchAllowed,
    };
  });
}
export type Decision = ReturnType<typeof evaluate>[number];

export function validate(row: Decision, draft: Draft) {
  if (row.hold) throw Error(row.hold);
  if (!row.channels.includes(draft.channel)) throw Error("Channel lacks consent.");
  if (!Number.isInteger(draft.percent) || draft.percent < 0 || draft.percent > policy.maxDiscount) throw Error(`Enter a whole discount from 0 to ${policy.maxDiscount}.`);
  if (draft.percent && !row.couponAllowed) throw Error("Coupon restricted to first-time buyers in low-selling sections.");
  if (draft.merch && !row.merchAllowed) throw Error("Shop add-on needs a fan with known shop purchases.");
  if (draft.merch && draft.percent) throw Error("Use one offer per message: a code or a shop add-on, not both.");
}

/** Move the sample forward in time. The decision rules never read a real clock. */
export function advance<T extends Signal>(signals: T[], hours: number): T[] {
  return signals.map((s) => ({ ...s, hours: s.hours + hours, days: s.days - Math.floor(hours / 24) }));
}

export function offerName(draft: Draft) {
  if (draft.percent) return `${draft.percent}% single-use code`;
  return draft.merch ? "Full price with a shop add-on" : "Full-price reminder";
}

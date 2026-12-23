import { offerName } from "../../engine/evaluate.ts";
import type { Draft } from "../../engine/evaluate.ts";
import { policy } from "../../engine/policy.ts";
import { count, money } from "../../lib/text.ts";
import type { ReviewRow } from "../../server/reviews.ts";

export const by = (channel: string) => (channel === "Push" ? "push" : "email");

export function shortOffer(d: Draft) {
  const channel = d.channel === "Push" ? "Push" : "Email";
  return d.percent ? `${channel}, ${d.percent}% code` : d.merch ? `${channel}, shop add-on` : `${channel}, full price`;
}
/** One line that says where a fan stands. Used on the stubs and in the list. */
export function standing(r: ReviewRow): string {
  if (r.bought) return "Bought";
  switch (r.status) {
    case "Approved": return unconfirmed(r) ? "Send not confirmed" : `Sent by ${by(r.sent?.channel ?? r.draft.channel)}`;
    case "Rejected": return "Rejected";
    case "Called": return "With the salesperson";
    case "Sales": return "Needs a phone call";
    case "Pending": return shortOffer(r.draft);
  }
  switch (r.holdCode) {
    case "too_soon": return `Ready in ${count(r.readyIn, "hour")}`;
    case "match_over": return "Match already played";
    case "club_not_live": return "Club not live yet";
    case "sold_out": return "Section sold out";
    case "already_bought": return "Bought";
    default: return "No agreed channel";
  }
}
/** The provider was asked, and its answer was never saved. */
export const unconfirmed = (r: ReviewRow) => r.sent?.status === "sending";
export type Tone = "wait" | "held" | "call" | "done";
export const toneOf = (r: ReviewRow): Tone =>
  unconfirmed(r) && !r.bought ? "held" : r.bought || r.status === "Approved" || r.status === "Called" ? "done" : r.status === "Pending" ? "wait" : r.status === "Sales" ? "call" : "held";

export function proposal(r: ReviewRow): { title: string; why: string } {
  if (r.bought) return { title: "This fan bought", why: "The engine will not contact them again about this match." };
  if (r.status === "Called") return { title: "Handed to the salesperson", why: "No message goes to this fan. The call is on the salesperson's list." };
  if (r.status === "Rejected") return { title: "Rejected", why: `Nothing was sent. Your reason: ${r.rejectReason?.toLowerCase()}.` };
  if (unconfirmed(r)) return { title: "This send was not confirmed", why: "It may have gone out, so it will not be sent again. Check with the provider before contacting this fan." };
  if (r.status === "Approved") return { title: `Sent by ${by(r.sent?.channel ?? "")}`, why: "Simulated. No real message left this machine." };
  if (r.status === "Sales") return { title: "Call this fan, do not message", why: `${count(r.latest.seats ?? 0, "Club seat")} worth ${money(r.latest.value ?? 0)}, from a season-pass holder. A person should check what the pass already covers.` };
  if (r.status === "Pending") {
    const how = r.draft.channel === "Push" ? "Push" : "Email";
    return { title: r.draft.percent ? `${how} a ${r.draft.percent}% single-use code` : r.draft.merch ? `${how} at full price, with a shop add-on` : `${how} at full price`, why: changed(r) ? `You changed this. The engine suggests: ${offerName({ channel: r.draft.channel, percent: r.proposal.percent, merch: r.proposal.merch }).toLowerCase()}.` : r.reason };
  }
  return { title: r.holdCode === "too_soon" ? `Wait ${count(r.readyIn, "more hour")}` : "Do not contact", why: r.reason };
}
/** A person chose a different offer from the engine's. */
const changed = (r: ReviewRow) => r.draft.percent !== r.proposal.percent || Boolean(r.draft.merch) !== r.proposal.merch;

/** What a discount would have cost, when the engine chose not to give one. */
export function protectedYield(r: ReviewRow): string | null {
  if (r.status !== "Pending" || r.draft.percent || r.proposal.percent || !r.latest.value) return null;
  const cost = money(r.latest.value * policy.discount / 100);
  if (r.couponAllowed) return `A ${policy.discount}% code would cost ${cost}. This fan came back ${r.latest.hours} hours ago, so try full price first.`;
  return `A ${policy.discount}% code would give away ${cost} in a section that is already ${r.latest.sold}% sold.`;
}

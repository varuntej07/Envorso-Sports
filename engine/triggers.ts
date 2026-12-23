import type { Trigger } from "./evaluate.ts";
import { policy } from "./policy.ts";

/** A fan started a ticket checkout and left. */
export const staleCart: Trigger = {
  id: "stale-cart",
  waitHours: policy.waitHours,
  propose(latest, account) {
    const firstTimeLowDemand = latest.sold !== null && latest.sold < policy.lowSellThrough && account?.lifetime === 0;
    const percent = firstTimeLowDemand && latest.hours >= policy.couponHours ? policy.discount : 0;
    const spend = account?.shop ?? 0; // null means not synced, which is unknown and never counts as spend
    const merch = !firstTimeLowDemand && spend >= policy.shopSpend;
    return {
      percent, merch, couponAllowed: firstTimeLowDemand, merchAllowed: spend > 0,
      reason: percent ? "First-time buyer, a section with plenty of seats, and a full day since they left."
        : firstTimeLowDemand ? "First-time buyer who was here today. Start with a full-price reminder."
        : merch ? "Regular buyer who also uses the club shop. Keep the tickets at full price and offer a shop add-on."
        : "These seats sell without help. A full-price reminder is enough.",
      ...(firstTimeLowDemand && !percent
        ? { next: { inHours: policy.couponHours - latest.hours, change: `a ${policy.discount}% single-use code` } }
        : {}),
    };
  },
};

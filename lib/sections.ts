import { carts } from "../data/carts.ts";
import { tiers } from "./bowl.ts";
import type { Tier } from "./places.ts";

/** Sell-through per section, from the sample. Upper Deck is only known for the match in 18 days and the one already played. */
export const sections = Object.fromEntries(tiers.map((t) => {
  const { sold, days } = carts.find((c) => c.section === t.name && c.days > 0)!;
  return [t.tier, { sold, days }];
})) as Record<Tier, { sold: number; days: number }>;
/** The same as shares, which is all the stadium needs. Pages pass this in, so the scene never loads the sample. */
export const soldShares = { lower: sections.lower.sold / 100, club: sections.club.sold / 100, upper: sections.upper.sold / 100 };

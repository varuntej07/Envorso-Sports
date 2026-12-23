import type { PlaceId } from "./places.ts";

/** Which fan's cart is which place. Marketer side only: a fan's page must never load this list. */
const byFan: Record<string, PlaceId> = {
  "F-511": "upperEnd", "F-092": "lowerCorner", "F-204": "lowerSide", "F-333": "clubBox", "F-777": "upperFar",
};
/** Undefined means the cart is for another ground, or has no place in this bowl yet. */
export const placeOf = (fan: string): PlaceId | undefined => byFan[fan];

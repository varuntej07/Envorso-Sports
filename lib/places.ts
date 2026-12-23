/**
 * Where each cart sits in the concept bowl. The sample data names a section, never a seat,
 * so this placement is illustrative and the page says so.
 */
export type Tier = "lower" | "club" | "upper";
export interface Place { tier: Tier; /** Position round the bowl, 0 to 1. */ around: number; row: number; seats: number }

export const places = {
  upperEnd: { tier: "upper", around: 0.472, row: 8, seats: 4 },
  lowerCorner: { tier: "lower", around: 0.628, row: 9, seats: 1 },
  lowerSide: { tier: "lower", around: 0.862, row: 11, seats: 2 },
  clubBox: { tier: "club", around: 0.765, row: 4, seats: 6 },
  upperFar: { tier: "upper", around: 0.965, row: 7, seats: 2 },
} satisfies Record<string, Place>;
export type PlaceId = keyof typeof places;

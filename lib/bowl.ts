import type { Place, Tier } from "./places.ts";
import { places } from "./places.ts";

/**
 * One geometry source for the stands, the seats, the hover areas and every camera.
 * Units are metres. The pitch runs along x. "around" is 0 to 1 anticlockwise from +x, seen from above.
 */
export interface TierShape {
  tier: Tier; name: string; rows: number; depth: number; offset: number; y: number; rise: number;
  blocks: number; firstBlock: number; spacing: number; /** Only the long sides, for the club level. */ sides?: number;
}
export const tiers: TierShape[] = [
  { tier: "lower", name: "Lower Bowl", rows: 21, depth: 0.86, offset: 0, y: 1.3, rise: 0.42, blocks: 28, firstBlock: 101, spacing: 0.66 },
  { tier: "club", name: "Club", rows: 5, depth: 1, offset: 19.4, y: 11.6, rise: 0.5, blocks: 28, firstBlock: 1, spacing: 0.72, sides: 44 },
  { tier: "upper", name: "Upper Deck", rows: 19, depth: 0.84, offset: 22.4, y: 18.6, rise: 0.58, blocks: 32, firstBlock: 201, spacing: 0.68 },
];
export const tierOf = (tier: Tier) => tiers.find((t) => t.tier === tier)!;
export const RIM = 40; // offset of the outer wall
export const BOX = { offset: 24.6, floor: 14.4, height: 3.5, depth: 6.2, half: 6.6 };

const A = 73, B = 47, POWER = 3, SAMPLES = 4096;
export interface Point { x: number; z: number; /** Unit vector pointing away from the pitch. */ nx: number; nz: number }

// The first row, walked once. Rows behind it are true parallel offsets, so every row keeps its depth.
const base: Point[] = [], walked = new Float64Array(SAMPLES + 1), turned = new Float64Array(SAMPLES + 1);
for (let i = 0; i <= SAMPLES; i++) {
  const t = (i / SAMPLES) * Math.PI * 2, c = Math.cos(t), s = Math.sin(t);
  const x = A * Math.sign(c) * Math.abs(c) ** (2 / POWER), z = B * Math.sign(s) * Math.abs(s) ** (2 / POWER);
  let nx = (Math.sign(x) * Math.abs(x / A) ** (POWER - 1)) / A, nz = (Math.sign(z) * Math.abs(z / B) ** (POWER - 1)) / B;
  const length = Math.hypot(nx, nz);
  nx /= length; nz /= length;
  base.push({ x, z, nx, nz });
  if (i) {
    const p = base[i - 1];
    walked[i] = walked[i - 1] + Math.hypot(x - p.x, z - p.z);
    turned[i] = turned[i - 1] + Math.atan2(p.nx * nz - p.nz * nx, p.nx * nx + p.nz * nz);
  }
}
const LENGTH = walked[SAMPLES];

function at(index: number, mix: number, offset: number): Point {
  const p = base[index], q = base[Math.min(index + 1, SAMPLES)];
  const nx0 = p.nx + (q.nx - p.nx) * mix, nz0 = p.nz + (q.nz - p.nz) * mix, l = Math.hypot(nx0, nz0);
  const nx = nx0 / l, nz = nz0 / l;
  return { x: p.x + (q.x - p.x) * mix + nx * offset, z: p.z + (q.z - p.z) * mix + nz * offset, nx, nz };
}
/** Smallest index whose value reaches the target. The lists only ever increase. */
function search(value: (i: number) => number, target: number) {
  let low = 0, high = SAMPLES;
  while (high - low > 1) { const mid = (low + high) >> 1; if (value(mid) <= target) low = mid; else high = mid; }
  const a = value(low), b = value(high);
  return { index: low, mix: b > a ? Math.min(1, Math.max(0, (target - a) / (b - a))) : 0 };
}
/** A point beside the pitch, "offset" metres behind the first row. */
export function around(u: number, offset: number): Point {
  const { index, mix } = search((i) => walked[i], (((u % 1) + 1) % 1) * LENGTH);
  return at(index, mix, offset);
}
/** Row length from the start of the bowl, which grows with the offset on the corners. */
const rowLength = (offset: number) => (i: number) => walked[i] + turned[i] * offset;
const indexOf = (u: number) => { const { index, mix } = search((i) => walked[i], u * LENGTH); return index + mix; };
const lengthAt = (offset: number, position: number) => {
  const i = Math.min(SAMPLES - 1, Math.floor(position)), f = rowLength(offset);
  return f(i) + (f(i + 1) - f(i)) * (position - i);
};

export const inSides = (shape: TierShape, u: number) => {
  if (!shape.sides) return true;
  const p = around(u, 0);
  return Math.abs(p.x) < shape.sides && Math.abs(p.nz) > 0.8;
};
export const rowY = (shape: TierShape, row: number) => shape.y + row * shape.rise;
export const rowOffset = (shape: TierShape, row: number) => shape.offset + (row + 0.5) * shape.depth;

/** Small seeded generator, so the crowd is the same on every load. */
export function random(seed: number) {
  let a = seed;
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export interface Seats {
  count: number; position: Float32Array; yaw: Float32Array; block: Float32Array; row: Uint8Array; taken: Uint8Array;
}
/** Every seat of one tier. "sold" is the share taken, straight from the sample data. */
export function seatsOf(shape: TierShape, sold: number): Seats {
  const position: number[] = [], yaw: number[] = [], block: number[] = [], row: number[] = [], taken: number[] = [];
  const next = random(shape.firstBlock * 7919);
  for (let b = 0; b < shape.blocks; b++) {
    const middle = (b + 0.5) / shape.blocks;
    if (!inSides(shape, middle)) continue;
    const from = indexOf(b / shape.blocks), to = b + 1 === shape.blocks ? SAMPLES : indexOf((b + 1) / shape.blocks);
    for (let r = 0; r < shape.rows; r++) {
      const offset = rowOffset(shape, r), start = lengthAt(offset, from) + 0.65, end = lengthAt(offset, to) - 0.65;
      const n = Math.floor((end - start) / shape.spacing);
      for (let i = 0; i < n; i++) {
        const { index, mix } = search(rowLength(offset), start + ((i + 0.5) * (end - start)) / n);
        const p = at(index, mix, offset);
        position.push(p.x, rowY(shape, r), p.z);
        yaw.push(Math.atan2(-p.nx, -p.nz));
        block.push(shape.firstBlock + b); row.push(r);
        taken.push(next() < sold ? 1 : 0);
      }
    }
  }
  return { count: yaw.length, position: new Float32Array(position), yaw: new Float32Array(yaw), block: new Float32Array(block), row: new Uint8Array(row), taken: new Uint8Array(taken) };
}

export interface Spot { x: number; y: number; z: number; nx: number; nz: number; yaw: number; index: number[] }
/** The real seats nearest a place, side by side in one row, and marked as not taken. */
export function claim(place: Place, seats: Seats): Spot {
  const shape = tierOf(place.tier), target = around(place.around, rowOffset(shape, place.row));
  let best = -1, distance = Infinity;
  for (let i = 0; i < seats.count; i++) {
    if (seats.row[i] !== place.row) continue;
    const d = Math.hypot(seats.position[i * 3] - target.x, seats.position[i * 3 + 2] - target.z);
    if (d < distance) { distance = d; best = i; }
  }
  let first = best - Math.floor((place.seats - 1) / 2);
  const same = (i: number) => seats.block[i] === seats.block[best] && seats.row[i] === place.row;
  while (!same(first)) first++;
  while (!same(first + place.seats - 1)) first--;
  const index = Array.from({ length: place.seats }, (_, i) => first + i);
  for (const i of index) seats.taken[i] = 0;
  const mean = (axis: number) => index.reduce((sum, i) => sum + seats.position[i * 3 + axis], 0) / index.length;
  return { x: mean(0), y: mean(1), z: mean(2), nx: target.nx, nz: target.nz, yaw: Math.atan2(-target.nx, -target.nz), index };
}

export const allPlaces = Object.entries(places) as [keyof typeof places, Place][];

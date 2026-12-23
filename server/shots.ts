import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** Painted stills found in public/shots, by name. None are needed: the live stadium is the default. */
export function shots(): Record<string, string> {
  const folder = join(process.cwd(), "public", "shots");
  if (!existsSync(folder)) return {};
  return Object.fromEntries(readdirSync(folder).filter((f) => /^[a-z-]+\.(jpe?g|png|webp)$/.test(f)).map((f) => [f.replace(/\.\w+$/, ""), `/shots/${f}`]));
}

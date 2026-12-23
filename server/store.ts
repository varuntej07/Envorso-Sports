import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Channel, Draft } from "../engine/evaluate.ts";
import type { Copy } from "../engine/message.ts";

export type CopySource = "template" | "claude" | "marketer";
export interface SavedCopy extends Copy { source: CopySource; note: string; channel: Channel }
export interface Review {
  status: "Pending" | "Approved" | "Rejected" | "Called";
  draft?: Draft; copy?: SavedCopy; rejectReason?: string; lastError?: string;
}
/** One row per message, written before the provider is called. */
export interface Send {
  id: string; token: string; key: string; team: string; fan: string; trigger: string;
  channel: Channel; draft: Draft; copy: Copy; code?: string; hour: number; at: string;
  status: "sending" | "accepted" | "failed"; receipt?: string; error?: string;
}
export interface Code { code: string; percent: number; key: string; state: "active" | "used" | "void" }
export interface Event { at: string; hour: number; name: string; key?: string; detail?: string }
export interface State {
  clock: number; stopped: boolean; failNext: boolean;
  reviews: Record<string, Review>; sends: Send[]; codes: Code[]; purchases: string[]; shown: string[]; events: Event[];
}

export const fresh = (): State => ({
  clock: 0, stopped: false, failNext: false,
  reviews: {}, sends: [], codes: [], purchases: [], shown: [], events: [],
});

const file = () => process.env.STATE_FILE ?? join(process.cwd(), ".data", "state.json");

/** Always from disk. Next.js can load this module more than once, and a stale copy could allow a second send. */
export function read(): State {
  if (!existsSync(/*turbopackIgnore: true*/ file())) return fresh();
  try {
    const saved = JSON.parse(readFileSync(/*turbopackIgnore: true*/ file(), "utf8"));
    // Losing the list of sends would allow a second message, so a file without one counts as broken, not as empty.
    if (!Array.isArray(saved?.sends)) throw Error("It has no list of sends.");
    return { ...fresh(), ...saved };
  } catch (cause) {
    throw Error(`The saved state in ${file()} cannot be read, so nothing will be sent. Repair that file, or remove it to start the demo over.`, { cause });
  }
}

function write(state: State) {
  const temporary = `${file()}.tmp`;
  const failed = (cause: unknown) => Error(`The change could not be saved. ${(cause as Error).message}`, { cause });
  try { mkdirSync(dirname(file()), { recursive: true }); writeFileSync(temporary, JSON.stringify(state, null, 1)); }
  catch (error) { throw failed(error); }
  for (let attempt = 1; ; attempt++) {
    try { renameSync(temporary, file()); return; }
    catch (error) {
      // OneDrive and virus scanners hold a file for a moment on Windows. Wait briefly, then give up loudly.
      const code = (error as NodeJS.ErrnoException).code ?? "";
      if (attempt >= 12 || !["EPERM", "EBUSY", "EACCES"].includes(code)) throw failed(error);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
}

/** Read, change and save with no await in between, so two requests cannot interleave. Throwing saves nothing. */
export function update<T>(change: (state: State) => T): T {
  const state = read();
  const result = change(state);
  write(state);
  return result;
}

export function log(state: State, name: string, key?: string, detail?: string) {
  state.events.push({ at: new Date().toISOString(), hour: state.clock, name, ...(key ? { key } : {}), ...(detail ? { detail } : {}) });
}

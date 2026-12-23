import Anthropic from "@anthropic-ai/sdk";
import type { Channel, Decision, Draft } from "../engine/evaluate.ts";
import { checkCopy, offerLine, template } from "../engine/message.ts";
import type { Copy } from "../engine/message.ts";
import type { SavedCopy } from "./store.ts";

export const draftId = (d: Draft) => `${d.channel}/${d.percent}/${d.merch ? "shop" : "tickets"}`;

export function templateCopy(row: Decision, channel: Channel, note: string): SavedCopy {
  return { ...template(row, channel), source: "template", note, channel };
}

/** Why Claude's wording was not used. The code is what the control page counts. */
export class CopyFallback extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}

const system = `You write one short message inviting a rugby fan back to a ticket checkout they left.
The message links to a 3D view of the pitch from the section they were looking at. That view is the reason to open it.

Write like a person at the club: warm, plain, specific, no hype.
Everything you may state is in the facts. Do not add dates, opponents, seat numbers, weather, scarcity or player names.
Do not mention that they left a cart or what the club knows about them. Do not include links; a button is added for you.
Say nothing about money, discounts, codes, the shop or an offer. If there is an offer, the line in addedAfterYourText follows your words, so do not repeat it.`;

const schema = {
  type: "object",
  properties: { subject: { type: "string" }, body: { type: "string" } },
  required: ["subject", "body"],
  additionalProperties: false,
} as const;

export const hasClaude = () =>
  Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN || process.env.ANTHROPIC_PROFILE);

/** Rules pick the fan, the offer and the channel. Claude only words it, and the checker has the last say. */
export async function claudeCopy(row: Decision, draft: Draft): Promise<SavedCopy> {
  const facts = {
    club: row.latest.team, section: row.latest.section, seats: row.latest.seats, daysUntilMatch: row.latest.days,
    channel: draft.channel, addedAfterYourText: offerLine(draft) || null,
    limits: draft.channel === "Push" ? "title up to 45 characters, message up to 85" : "subject up to 55 characters, message up to 320",
  };
  let response;
  try {
    response = await new Anthropic().beta.messages.create({
      model: "claude-opus-5-6",
      max_tokens: 4000,
      system,
      output_config: { effort: "low", format: { type: "json_schema", schema } },
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      messages: [{ role: "user", content: `Facts:\n${JSON.stringify(facts, null, 1)}` }],
    }, { timeout: 8000, maxRetries: 0 });
  } catch (error) {
    if (error instanceof Anthropic.APIConnectionTimeoutError) throw new CopyFallback("timeout", "Claude took longer than 8 seconds.");
    if (error instanceof Anthropic.AuthenticationError) throw new CopyFallback("auth", "The Claude key was refused.");
    if (error instanceof Anthropic.RateLimitError) throw new CopyFallback("rate_limit", "Claude is rate limited right now.");
    if (error instanceof Anthropic.APIError) throw new CopyFallback("api_error", `Claude returned an error${error.status ? ` (${error.status})` : ""}.`);
    if (error instanceof Anthropic.AnthropicError) throw new CopyFallback("auth", "The Claude sign-in could not be used.");
    throw error;
  }
  if (response.stop_reason !== "end_turn") throw new CopyFallback("incomplete", `Claude stopped early (${response.stop_reason}).`);
  const text = response.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  let copy: Copy;
  try { copy = JSON.parse(text) as Copy; }
  catch { throw new CopyFallback("not_json", "Claude's reply was not in the expected format."); }
  if (typeof copy.subject !== "string" || typeof copy.body !== "string") throw new CopyFallback("not_json", "Claude's reply was missing a field.");
  const problems = checkCopy(copy, row, draft);
  if (problems.length) throw new CopyFallback("failed_check", `Claude's wording failed the check. ${problems.join(" ")}`);
  return { subject: copy.subject, body: copy.body, source: "claude", note: "Written by Claude, then checked.", channel: draft.channel };
}

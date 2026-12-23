import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import type { Send } from "./store.ts";

/** How long a provider may take. Running out of time is not a no: the message may still have gone out. */
export const providerLimit = 8_000;
/** The provider clearly said no. After any other error the message may still have gone out. */
export class NotAccepted extends Error {}

/** Stand-ins for the transactional email provider and the app's push service. Nothing leaves this machine. */
export async function deliver(send: Send, fail: boolean, signal: AbortSignal): Promise<string> {
  await wait(120, undefined, { signal });
  if (fail) throw new NotAccepted(`The ${send.channel === "Push" ? "push" : "email"} provider did not accept the message.`);
  return `${send.channel === "Push" ? "push" : "email"}_${randomUUID().slice(0, 8)}`;
}

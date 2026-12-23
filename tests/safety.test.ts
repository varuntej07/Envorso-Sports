import { after, beforeEach, mock, test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { carts } from "../data/carts.ts";
import { advance, evaluate, validate } from "../engine/evaluate.ts";
import type { Signal, Trigger } from "../engine/evaluate.ts";
import { policy } from "../engine/policy.ts";
import { staleCart } from "../engine/triggers.ts";
import { checkCopy, codeToCome, finished, template } from "../engine/message.ts";
import { act, buy, configure, control, queue, Refusal, seatPass, Unconfirmed } from "../server/reviews.ts";
import { read } from "../server/store.ts";

// A folder with a space in it: the first version could not save in one.
const folder = mkdtempSync(join(tmpdir(), "fan offers "));
process.env.STATE_FILE = join(folder, "state.json");
for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_PROFILE"]) delete process.env[k];
beforeEach(() => rmSync(process.env.STATE_FILE!, { force: true }));
after(() => rmSync(folder, { recursive: true, force: true }));

const row = (fan: string) => queue().rows.find((r) => r.fan === fan)!;
const approve = (fan: string) => {
  const r = row(fan);
  return act({ action: "approve", key: r.key, seen: { subject: r.copy.subject, body: r.copy.body, draft: r.draft } });
};
const refused = (code: string) => (e: unknown) => e instanceof Refusal && e.code === code;

test("every fan gets the decision in the spec", () => {
  const got = Object.fromEntries(evaluate(carts).map((r) => [r.fan, r.holdCode ?? `${r.draft.channel} ${r.draft.percent}`]));
  assert.deepEqual(got, {
    "F-204": "too_soon", "F-511": "Email 0", "F-092": "Push 0", "F-333": "season_pass", "F-777": "match_over", "F-618": "club_not_live",
  });
});

test("the clock wakes F-204 at +2h and changes F-511 to a code at +19h", () => {
  const at = (h: number, fan: string) => evaluate(advance(carts, h)).find((r) => r.fan === fan)!;
  assert.equal(at(1, "F-204").readyIn, 1);
  assert.equal(at(2, "F-204").hold, "");
  assert.deepEqual(at(2, "F-204").draft, { channel: "Push", percent: 0, merch: true });
  assert.equal(at(18, "F-511").draft.percent, 0);
  assert.equal(at(19, "F-511").draft.percent, 10);
});

test("protected sections, opt-outs and caps hold for hand-made requests too", async () => {
  const f092 = row("F-092"), f511 = row("F-511");
  await assert.rejects(act({ action: "save", key: f092.key, draft: { channel: "Email", percent: 0 } }), refused("invalid_offer"));
  await assert.rejects(act({ action: "save", key: f092.key, draft: { channel: "Push", percent: 5 } }), refused("invalid_offer"));
  for (const percent of [16, -1, 7.5, Number.NaN]) await assert.rejects(act({ action: "save", key: f511.key, draft: { channel: "Email", percent } }), refused("invalid_offer"));
  await assert.rejects(approve("F-204"), refused("too_soon"));
  await assert.rejects(approve("F-777"), refused("match_over"));
  await assert.rejects(approve("F-618"), refused("club_not_live"));
  await assert.rejects(approve("F-333"), refused("season_pass"));
  assert.equal(read().sends.length, 0);
  assert.equal(control().counts.send_refused, 4);
});

test("two approvals at the same moment send one message", async () => {
  const results = await Promise.allSettled([approve("F-092"), approve("F-092")]);
  assert.deepEqual(results.map((r) => r.status).sort(), ["fulfilled", "rejected"]);
  assert.equal(read().sends.length, 1);
  configure({ set: "clock", hours: 0 });
  await assert.rejects(approve("F-092"), refused("already_done"));
});

test("what was approved is exactly what was on screen", async () => {
  const old = row("F-511");
  configure({ set: "clock", hours: 19 }); // the offer is now a code, but the page still shows full price
  await assert.rejects(act({ action: "approve", key: old.key, seen: { subject: old.copy.subject, body: old.copy.body, draft: old.draft } }), refused("changed"));
  await approve("F-511");
  const [send] = read().sends;
  assert.equal(send.draft.percent, 10);
  assert.ok(send.copy.body.includes(send.code!) && !send.copy.body.includes(codeToCome));
});

test("a failed provider is visible, voids the code and is not retried", async () => {
  configure({ set: "clock", hours: 19 });
  configure({ set: "failNext", on: true });
  await approve("F-511");
  assert.equal(row("F-511").status, "Pending");
  assert.match(row("F-511").lastError!, /Not sent/);
  assert.equal(read().codes[0].state, "void");
  await approve("F-511"); // a person tries again
  assert.deepEqual(read().sends.map((s) => s.status), ["failed", "accepted"]);
});

test("a failed send does not freeze the offer, but a person's edit holds", async () => {
  configure({ set: "failNext", on: true });
  await approve("F-511"); // full price at +0h, and it fails
  configure({ set: "clock", hours: 19 });
  assert.equal(row("F-511").draft.percent, 10); // the engine has moved on to the code, and so has the offer
  await act({ action: "save", key: row("F-511").key, draft: { channel: "Email", percent: 5 } });
  configure({ set: "clock", hours: 20 });
  assert.equal(row("F-511").draft.percent, 5);
});

test("a send that went out but could not be saved is never sent again", async () => {
  configure({ set: "clock", hours: 19 }); // F-511 gets a code, which must stay good because the fan may have it
  const sending = approve("F-511");
  const blocked = `${process.env.STATE_FILE}.tmp`;
  mkdirSync(blocked); // the approval is saved and the provider is answering: from here on, saving fails
  await assert.rejects(sending, (e: unknown) => e instanceof Unconfirmed && /accepted this message, but that could not be saved/.test(e.message));
  rmSync(blocked, { recursive: true });
  assert.equal(read().sends[0].status, "sending");
  assert.equal(read().codes[0].state, "active");
  assert.equal(control().stuck, 1);
  await assert.rejects(approve("F-511"), refused("already_done"));
  assert.equal(read().sends.length, 1);
  assert.equal(seatPass(row("F-511").sent!.token)?.percent, 10); // the link in that message works
});

test("stop switch blocks sends, survives a restart of the demo, and unreadable state sends nothing", async () => {
  configure({ set: "stopped", on: true });
  await assert.rejects(approve("F-092"), refused("stopped"));
  configure({ set: "reset" });
  assert.equal(control().stopped, true);
  for (const broken of ["{ not json", "null", "{}", ""]) {
    writeFileSync(process.env.STATE_FILE!, broken);
    assert.throws(() => queue(), /nothing will be sent/, broken);
  }
  rmSync(process.env.STATE_FILE!);
});

test("edits are counted as what they were, and new wording does not freeze the offer", async () => {
  const save = (draft: object, copy?: object) => act({ action: "save", key: row("F-511").key, draft: draft as never, copy: copy as never });
  const start = row("F-511"), words = { subject: "Your corner of the ground", body: "Four seats, eighteen days to go. See the pitch from up there." };
  await save(start.draft, { subject: start.copy.subject, body: start.copy.body }); // saved with nothing changed
  assert.equal(control().counts.edited, undefined);
  await save(start.draft, words);
  assert.deepEqual(control().reasons.edited, { wording: 1 });
  configure({ set: "clock", hours: 19 });
  assert.equal(row("F-511").draft.percent, 10); // still the engine's offer
  assert.equal(row("F-511").copy.body, words.body); // still the person's words, which never held the offer
  await save({ channel: "Email", percent: 5 }, words); // what the editor sends when only the percent changes
  assert.deepEqual(control().reasons.edited, { wording: 1, offer: 1 });
  assert.equal(row("F-511").draft.percent, 5);
  configure({ set: "clock", hours: 24 }); // a day later "eighteen days" is no longer true
  assert.match(row("F-511").copy.note, /earlier wording no longer fits/);
  await approve("F-511");
  assert.match(read().sends[0].copy.body, /in 17 days.* Take 5% off with your single-use code SEA-[0-9A-F]{10}\.$/);
});

test("a provider that gives no clear answer is not a refusal", async () => {
  const limit = mock.method(AbortSignal, "timeout", () => AbortSignal.abort()); // the time is already up
  const sending = approve("F-092");
  limit.mock.restore();
  await assert.rejects(sending, (e: unknown) => e instanceof Unconfirmed && /may have gone out/.test(e.message));
  assert.deepEqual([read().sends[0].status, read().sends[0].error], ["sending", "No answer within 8 seconds."]);
  assert.deepEqual(control().reasons.send_unconfirmed, { "No answer within 8 seconds.": 1 });
  await assert.rejects(approve("F-092"), refused("already_done"));
  assert.throws(() => configure({ set: "reset" }), refused("sending")); // no clearing the record while a message is on its way
});

test("nothing a fan's browser loads leads to the sample, the rules or the list of fans", () => {
  const seen = new Set<string>();
  const walk = (file: string) => {
    if (seen.has(file)) return;
    seen.add(file);
    for (const m of readFileSync(file, "utf8").matchAll(/^(?:import|export)(?! type)[^;"]*?from "(\.[^"]+)"|import\("(\.[^"]+)"\)/gm)) walk(resolve(dirname(file), m[1] ?? m[2]));
  };
  walk(resolve("components/review/FanSeat.tsx"));
  const loaded = [...seen].map((f) => f.slice(resolve(".").length + 1).replaceAll("\\", "/"));
  assert.ok(loaded.includes("components/stadium/scene.ts") && loaded.includes("lib/bowl.ts"), "the walk itself must work");
  assert.deepEqual(loaded.filter((f) => /^(data|engine|server)\/|cart-places|sections/.test(f)), []);
  for (const f of seen) assert.doesNotMatch(readFileSync(f, "utf8"), /\bF-\d{3}\b|\bC-1\d{3}\b/, f);
});

test("buying closes the loop, uses the code once and leaks nothing about the fan", async () => {
  configure({ set: "clock", hours: 19 });
  await approve("F-511");
  const { token } = row("F-511").sent!;
  assert.doesNotMatch(JSON.stringify(seatPass(token)), /F-511|C-100|lifetime|shop/);
  assert.equal(seatPass("made-up"), undefined);
  assert.equal(buy(token).state, "bought");
  assert.throws(() => buy(token), refused("already_bought"));
  assert.equal(read().codes[0].state, "used");
  assert.equal(row("F-511").bought, true);
  assert.equal(evaluate(carts, new Set(read().purchases)).find((r) => r.fan === "F-511")!.holdCode, "already_bought");
});

test("season-pass holder becomes a call, and nobody else can", async () => {
  await assert.rejects(act({ action: "call", key: row("F-092").key }), refused("not_a_call"));
  await act({ action: "call", key: row("F-333").key });
  assert.equal(row("F-333").status, "Called");
  assert.equal(read().sends.length, 0);
});

test("a second trigger plugs in without touching the engine", () => {
  const shopBuyer: Trigger = {
    id: "shop-buyer", waitHours: 48,
    propose: () => ({ percent: 0, merch: false, couponAllowed: false, merchAllowed: false, reason: "Bought from the shop, never bought a ticket." }),
  };
  const base: Signal = {
    trigger: "shop-buyer", id: "S-1", fan: "F-900", team: "Seawolves", source: "Web", match: "Next home match", days: 4, hours: 50,
    section: "Lower Bowl", sold: 88, seats: null, value: null, lifetime: 0, lastPurchase: "Never", shop: 60, pass: false, email: true, push: false,
  };
  const signals = [...carts, base, { ...base, id: "S-2", fan: "F-901", hours: 5 }, { ...base, id: "S-3", fan: "F-902", email: false }];
  const rows = evaluate(signals, new Set(), [staleCart, shopBuyer]);
  assert.equal(rows.length, 9);
  assert.deepEqual(rows.slice(6).map((r) => r.holdCode), [undefined, "too_soon", "no_channel"]);
  assert.doesNotThrow(() => validate(rows[6], rows[6].draft));
  assert.throws(() => evaluate(signals), /not registered/);
});

test("free wording can never carry an offer, and honest wording gets through", () => {
  const rows = evaluate(advance(carts, 2)).filter((x) => !x.hold), r = rows.find((x) => x.fan === "F-511")!;
  const drafts = [r.draft, { channel: "Email" as const, percent: 10 }, { channel: "Email" as const, percent: 0, merch: true }];
  for (const x of rows) for (const channel of ["Email", "Push"] as const) for (const d of drafts) assert.deepEqual(checkCopy(template(x, channel), x, { ...d, channel }), []);
  const bad = [
    // discounts and prices, in digits and in words
    "Take 10% off today.", "Come back for ten percent off.", "Take twenty-five per cent off.", "Take half off.", "Get ½ off.", "Take a fifth off.", "Take 10 off.", "Get money off tonight.", "Only $35 a seat.", "Seats are 18 each.", "Seats are eighteen each.",
    "Half the usual price tonight.", "We dropped the price for you.", "Your seat for a fiver.", "Your seat is only thirty bucks.", "Pay half tonight.", "Pay less tonight.", "A third less than you saw.", "Your seat is in our sale.", "Marked down for you tonight.",
    "Your seat costs nothing tonight.", "No charge for your seat.", "These are on us.", "Yours for nothing.", "A bargain for 4.", "Save a little today.", "Your discount is doubled.", "Buy one, get one.", "Two for one tonight.", "Our treat this week.", "Seats at mates' rates.",
    // codes, links and slots
    "Enter MATCHDAY at checkout.", "Enter MATCHDAY for more.", "Use save10 tonight.", "Try SEA-9F2K1.", "Use {code}.", "Hello {name}.", "See it at seawolves.com", "Book at bit.ly/seawolves",
    // the shop, pressure, tracking
    "Grab a scarf from the shop.", "Hurry, selling fast.", "Only 4 seats left.", "We noticed you left something.",
  ];
  // Phrases the checker lets through must never carry an amount past it, whether they sit around it or beside it.
  const amounts = ["20 percent", "twenty percent", "20%", "fifty dollars", "$50", "half", "20", "ten", "a fifth", "a third"];
  for (const x of amounts) bad.push(`We are kicking ${x} off your seats.`, `Kick ${x} off tonight.`, `Kick-off ${x} off tonight.`, `Kickstart with ${x} off.`, `The club offers you ${x} back.`, `Feel free to take ${x} off.`, `Half-time, ${x} off.`);
  bad.push("We cover the other half of your seats.", "The second half is on us.");
  for (const body of bad) for (const x of rows) for (const d of drafts) assert.notDeepEqual(checkCopy({ subject: "The view", body }, x, d), [], body);
  for (const body of ["Your 5 seats are waiting.", "Four days to go."]) assert.notDeepEqual(checkCopy({ subject: "The view", body }, r, r.draft), [], `${body} is not true for this fan`);
  assert.notDeepEqual(checkCopy({ subject: "10% off for you", body: "See the view." }, r, drafts[1]), [], "the title follows the same rule");
  const good = [
    "Your 4 seats in the Upper Deck are 18 days away.", "Four seats, one view. See it in 3D before kick-off.", "Eighteen days to go.", "There is room for all four of you.", "Feel free to look around.", "Kick things off with a look at the pitch.",
    "Half-time looks different from up there.", "It is worth the climb.", "The Upper Deck offers a clear view of both tries.", "Take a look, then decide.", "Nothing beats the noise from up here.",
  ];
  for (const body of good) assert.deepEqual(checkCopy({ subject: "The view", body }, r, r.draft), [], body);
  assert.deepEqual(checkCopy({ subject: "Look", body: "See how close the Lower Bowl gets you." }, rows.find((x) => x.fan === "F-092")!, { channel: "Push", percent: 0 }), []);
  // The offer itself is written from the approved draft, so it always matches it.
  assert.match(finished(template(r, "Email"), drafts[1], "SEA-1").body, /up there\. Take 10% off with your single-use code SEA-1\.$/);
  assert.equal(finished(template(r, "Email"), drafts[0]).body, template(r, "Email").body);
  assert.equal(finished({ subject: "", body: "See the view" }, drafts[1], "SEA-1").body, "See the view. Take 10% off with your single-use code SEA-1.");
});

test("Claude's reply is used when it passes and replaced when it does not", async () => {
  let reply: object | "hang" = {};
  let asked = "";
  const api = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => (body += d)).on("end", () => {
      asked = body;
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({
        id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-6", stop_reason: "end_turn", stop_sequence: null,
        content: [{ type: "text", text: JSON.stringify(reply) }], usage: { input_tokens: 1, output_tokens: 1 },
      }));
    });
  });
  await new Promise<void>((done) => api.listen(0, "127.0.0.1", done));
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${(api.address() as { port: number }).port}`;
  process.env.ANTHROPIC_API_KEY = "test-only";
  try {
    reply = { subject: "Your corner of the ground", body: "See how close the Lower Bowl gets you to the pitch." };
    await act({ action: "write", key: row("F-092").key });
    assert.equal(row("F-092").copy.source, "claude");
    assert.doesNotMatch(asked, /F-092|C-1003|180|\$/); // no fan ID, cart ID, history or price in the prompt
    reply = { subject: "20% off tonight", body: "Hurry back for 20% off." };
    await act({ action: "write", key: row("F-511").key });
    assert.equal(row("F-511").copy.source, "template");
    assert.match(row("F-511").copy.note, /failed the check/);
    assert.equal(control().reasons.copy_fallback.failed_check, 1);
  } finally {
    api.close();
    for (const k of ["ANTHROPIC_BASE_URL", "ANTHROPIC_API_KEY"]) delete process.env[k];
  }
});

test("a fan messaged about another match this week is not messaged again", async () => {
  const other = { id: "x", token: "t", key: "Seawolves/F-092/Another match", team: "Seawolves", fan: "F-092", trigger: "stale-cart", channel: "Push", draft: { channel: "Push", percent: 0 }, copy: { subject: "a", body: "b" }, hour: 0, at: "", status: "accepted" };
  writeFileSync(process.env.STATE_FILE!, JSON.stringify({ sends: [other] }));
  await assert.rejects(approve("F-092"), refused("too_often"));
  writeFileSync(process.env.STATE_FILE!, JSON.stringify({ sends: [{ ...other, hour: -policy.messageGapHours }] }));
  await approve("F-092");
  assert.equal(read().sends.length, 2);
});

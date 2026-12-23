import type { Channel, Decision, Draft } from "./evaluate.ts";

/** The invitation a person or Claude may word freely. It never carries the offer: offerLine adds that. */
export interface Copy { subject: string; body: string }

const seatsIn = (row: Decision) => {
  const n = row.latest.seats;
  return `${n === null ? "seats" : `${n} seat${n === 1 ? "" : "s"}`} in the ${row.latest.section}`;
};

export function template(row: Decision, channel: Channel): Copy {
  if (channel === "Push") return { subject: `See the pitch from the ${row.latest.section}`, body: "Take a look from your seat before you decide." };
  return {
    subject: `The view from the ${row.latest.section}`,
    body: `You were looking at ${seatsIn(row)} for the ${row.latest.team} home match in ${row.latest.days} day${row.latest.days === 1 ? "" : "s"}. Before you decide, see the pitch from up there.`,
  };
}

/** What a preview shows where the real code will be. Codes are made when a person approves. */
export const codeToCome = "SEA-XXXXXXXXXX";
/** The one place an offer is put into words. It is written from the approved offer, so it cannot say anything else. */
export const offerLine = (draft: Draft, code = codeToCome): string =>
  draft.percent ? `Take ${draft.percent}% off with your single-use code ${code}.` : draft.merch ? "You can add club shop items to the same order." : "";
/** The whole message, exactly as the fan gets it. */
export const finished = (copy: Copy, draft: Draft, code?: string): Copy => {
  const line = offerLine(draft, code), words = copy.body.trim();
  return { subject: copy.subject, body: line ? `${words}${/[.!?]$/.test(words) ? "" : "."} ${line}` : copy.body };
};

const ones = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const teens = ["ten", "eleven", "twelve", "thirteen", "fourteen", "fifteen", "sixteen", "seventeen", "eighteen", "nineteen"];
const tens = ["twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const valueOf = (word: string) => {
  const w = word.toLowerCase();
  return tens.includes(w) ? (tens.indexOf(w) + 2) * 10 : teens.includes(w) ? teens.indexOf(w) + 10 : ones.indexOf(w) + 1;
};
const numberWords = {
  tens: new RegExp(`\\b(${tens.join("|")})(?:[\\s-]+(${ones.join("|")}))?\\b`, "gi"),
  small: new RegExp(`\\b(?:${[...teens, ...ones.slice(1)].join("|")})\\b`, "gi"),
};
const counted = "seat|ticket|place|people|of you|day";
/** "Four seats" and "4 seats" have to meet the same rule, so number words become digits first. "One" only counts next to a unit. */
const inDigits = (text: string) => text
  .replace(numberWords.tens, (_, ten: string, one?: string) => String(valueOf(ten) + (one ? valueOf(one) : 0)))
  .replace(numberWords.small, (w) => String(valueOf(w)))
  .replace(new RegExp(`\\bone(?=[\\s-]*(?:${counted}))`, "gi"), "1")
  .replace(/\bdozen\b/gi, "12").replace(/\bhundred\b/gi, "100");

/** Everyday phrases that only look like an offer. Fixed wording only: a gap for any word here would hide a real discount from the checks. */
const harmless = /\bkick(?:s|ed|ing)?[\s-]?off\b|\bkick(?:s|ed|ing)? (?:things|it|the (?:day|night|season|match)) off\b|\bfeel free\b|\bhalf[\s-]?time\b|\bhalfway\b|\b3D\b|\boffers(?= (?:you )?(?:an?|the)\b)/gi;
/** Any talk of money, for every offer. The offer line already says all there is to say about it. */
const money = new RegExp([
  "[$£€¥%]", "\\bper ?cent\\b",
  `\\b(?:${[
    "pric\\w*", "pay\\w*", "paid", "costs?", "costing", "charg\\w*", "fees?", "cash\\w*", "money", "dollars?", "bucks?", "quid", "pounds?", "euros?", "cents?", "usd", "fivers?", "tenners?", "pence", "budget", "afford\\w*", "spend\\w*", "spent", "value", "rates?",
    "off", "less", "lower\\w*", "half", "halve\\w*", "(?:a|1|one|\\d) (?:third|quarter|fourth|fifth|sixth|eighth|tenth)s?", "fraction", "double\\w*", "discount\\w*", "promo\\w*", "sav(?:e|es|ed|er|ers|ing|ings)", "coupons?", "vouchers?", "codes?", "deals?", "offers?", "bargain\\w*", "cheap\\w*", "reduc\\w*", "rebates?", "refund\\w*", "sales?", "mark(?:ed)?[\\s-]?downs?", "slash\\w*", "bogo", "redeem\\w*", "check[\\s-]?out",
    "free", "gratis", "complimentary", "for nothing", "on us", "on the house", "our treat", "a steal", "buy (?:1|one)", "early[\\s-]?bird", "concessions?", "credits?", "expensive", "gifts?", "bonus\\w*", "rewards?", "prizes?", "perks?", "upgrad\\w*",
  ].join("|")})\\b`,
].join("|"), "gi");

const limits = { Email: { subject: 60, body: 420 }, Push: { subject: 50, body: 160 } };

/** Every reason this wording must not reach a fan. An empty list means it may. Runs on model and human text alike. */
export function checkCopy(copy: Copy, row: Decision, draft: Draft): string[] {
  const problems: string[] = [], max = limits[draft.channel];
  const written = `${copy.subject}\n${copy.body}`.normalize("NFKC").replace(/\p{Cf}/gu, "");
  if (!copy.subject.trim() || !copy.body.trim()) problems.push("The title and the message both need text.");
  if (copy.subject.length > max.subject) problems.push(`The title is over ${max.subject} characters.`);
  if (finished(copy, draft).body.length > max.body) problems.push(`The message is over ${max.body} characters.`);

  // The section's own name may hold a word like "Lower", so it is set aside before the words are checked.
  const section = new RegExp(row.latest.section.replace(/[^\w\s]/g, "\\$&"), "gi");
  const text = inDigits(written.replace(section, " ").replace(harmless, " "));

  // A number passes only next to the thing it counts: "18 days" is a fact, "18 each" is a price.
  const unexplained = text.replace(new RegExp(`\\b(\\d+)[\\s-]*(${counted})s?\\b`, "gi"),
    (whole, n: string, unit: string) => (Number(n) === (unit.toLowerCase() === "day" ? row.latest.days : row.latest.seats) ? " " : whole));
  const wrong = unexplained.match(/\d+(?:[.,]\d+)*/g);
  if (wrong) problems.push(`Contains ${[...new Set(wrong)].join(", ")}, which is not a fact about these seats.`);

  const talk = [...new Set(text.match(money)?.map((w) => `"${w.toLowerCase()}"`))];
  if (talk.length) problems.push(`Talks about money or an offer (${talk.slice(0, 4).join(", ")}). The offer is added after your words.`);
  if (/\b(?:shop|merch\w*|scar(?:f|ves)|jerseys?)\b/i.test(text)) problems.push("Mentions the shop. When the offer includes it, that line is added after your words.");
  if (/[{}]/.test(text)) problems.push("Contains a placeholder that will not be filled in.");
  if (/\b[A-Z]{5,}\b|\b[A-Z0-9]+-[A-Z0-9]{3,}\b/.test(unexplained) || /\b(?=\w*\d)(?=\w*[a-z])\w+\b/i.test(unexplained)) problems.push("Contains something that looks like a code.");
  if (/https?:|www\.|\b[\w-]+\.[a-z]{2,}\b/.test(text)) problems.push("Contains a link. The seat link is added when it is sent.");
  if (/guarantee|last (?:chance|few)|hurry|almost gone|(?:selling|going) fast|sell(?:ing)? out|sold out|running out|miss out|limited|be quick|act now|only \w+ (?:seats? |tickets? )?(?:left|remaining)/i.test(text)) problems.push("Makes a promise or adds pressure the data does not support.");
  if (/abandon|we noticed|your (?:purchase )?history|haven'?t (?:bought|been)|\bF-\d+/i.test(text)) problems.push("Tells the fan what we track about them.");
  return problems;
}

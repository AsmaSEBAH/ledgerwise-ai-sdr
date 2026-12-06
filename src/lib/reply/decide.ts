// What should happen to one prospect message? This function DECIDES; it sends nothing, books
// nothing and writes nothing. handleInbound() applies the decision, and the evaluation
// (npm run eval) runs this same function in a dry run, so what is measured is what runs live.
//
// Order matters, and it is the order of the Ledgerwise rules:
//   1. stop words (code only, before any model)        → stop, send nothing
//   2. "are you a bot?"  (words, or the model's read)  → fixed honest answer
//   3. price question    (words, or the model's read)  → no number, offer times
//   4. "always hand to a human" topics (words)         → a person
//   5. the model's read of the message, routed by code → times / booking / KB answer / a person
// Anything unclear, low-confidence or failing a check ends as a hand-off: nothing is sent.
import { OFFER_WINDOW_DAYS, pickOfferTimes } from "@/lib/calendar/offer-times";
import type { Kb } from "@/lib/kb/parse";
import { produceAnswer, type AnswerInput, type ModelAnswer } from "./answer";
import { validateReply } from "./checks";
import type { ClassifyInput } from "./classify";
import { declinePriceText, disclosureText, offerTimesText, suggestedDraft, timeNotFreeText, wrapReply } from "./compose";
import { checkStop } from "./guard";
import { asksIfBot, findHandoffTopic, mentionsPrice } from "./signals";
import { MIN_CONFIDENCE, type Classification, type Decision, type ReplyAction } from "./types";

export type DecideInput = {
  text: string;
  /** The contact's first name for the greeting; null → "Hi there". */
  firstName: string | null;
  /** The times offered earlier in this conversation (ISO, UTC), in the order offered. */
  offered: string[];
  lastOutbound: string | null;
  now: Date;
};

/** Everything outside the pure rules is passed in, so tests use fakes and the evaluation sends nothing. */
export type DecideDeps = {
  kb: Kb;
  classify: (input: ClassifyInput) => Promise<Classification>;
  writeAnswer: (input: AnswerInput) => Promise<ModelAnswer>;
  /** Free start times between two dates, as ISO strings (UTC). */
  freeSlots: (from: Date, to: Date) => Promise<string[]>;
};

const DAY_MS = 24 * 60 * 60 * 1000;

const handoff = (reason: string, suggestedBody: string | null, classification: Classification | null): Decision => ({
  kind: "handoff",
  reason,
  suggestedBody,
  classification,
});

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error)).replace(/\s+/g, " ").slice(0, 160);

/** Three free times from the calendar, or null when none could be found. Throws if the calendar is down. */
async function offerSlots(deps: DecideDeps, now: Date): Promise<string[] | null> {
  const free = await deps.freeSlots(now, new Date(now.getTime() + OFFER_WINDOW_DAYS * DAY_MS));
  const picked = pickOfferTimes(free, now);
  return picked.length > 0 ? picked : null;
}

/** A reply is only a reply if it passes every outgoing check. Otherwise a person decides. */
function checkedReply(args: {
  firstName: string | null;
  action: ReplyAction;
  body: string;
  offeredSlots: string[];
  kbIds?: string[];
  reason: string;
  classification: Classification | null;
}): Decision {
  const checks = validateReply(args.body, { askedIfBot: args.action === "disclose_ai", requireSignature: true });
  const failed = checks.filter((check) => !check.passed);
  if (failed.length > 0) {
    return handoff(`A check failed on the reply, so nothing was sent: ${failed.map((check) => check.detail ?? check.check).join(" ")}`, wrapReply(args.firstName, suggestedDraft("other")), args.classification);
  }
  return { kind: "reply", action: args.action, body: args.body, offeredSlots: args.offeredSlots, kbIds: args.kbIds ?? [], reason: args.reason, classification: args.classification };
}

async function replyWithTimes(
  deps: DecideDeps,
  input: DecideInput,
  action: "offer_times" | "decline_price",
  reason: string,
  classification: Classification | null,
  textFor: (slots: string[]) => string,
  fallbackDraft: string,
): Promise<Decision> {
  let slots: string[] | null;
  try {
    slots = await offerSlots(deps, input.now);
  } catch (error) {
    return handoff(`The calendar could not be read (${messageOf(error)}), so no times were offered.`, wrapReply(input.firstName, fallbackDraft), classification);
  }
  if (!slots) {
    return handoff("The calendar has no free business-day times in the next two weeks.", wrapReply(input.firstName, fallbackDraft), classification);
  }
  return checkedReply({ firstName: input.firstName, action, body: wrapReply(input.firstName, textFor(slots)), offeredSlots: slots, reason, classification });
}

/** The time the prospect picked: one of the offered times, or a time they named that is free. */
async function pickedSlot(deps: DecideDeps, input: DecideInput, classification: Classification): Promise<{ slot: string } | { notFree: true } | { unclear: true }> {
  const { pickedOption, proposedStart } = classification;
  if (pickedOption !== null && input.offered[pickedOption - 1]) return { slot: input.offered[pickedOption - 1] };

  const named = proposedStart ? new Date(proposedStart) : null;
  if (!named || Number.isNaN(named.getTime()) || named.getTime() <= input.now.getTime()) return { unclear: true };
  const free = await deps.freeSlots(new Date(named.getTime() - DAY_MS), new Date(named.getTime() + DAY_MS));
  const match = free.map((iso) => new Date(iso).toISOString()).find((iso) => iso === named.toISOString());
  return match ? { slot: match } : { notFree: true };
}

export async function decideReply(input: DecideInput, deps: DecideDeps): Promise<Decision> {
  // 1. Stop words come first, in code, before any model sees the message.
  const stop = checkStop(input.text);
  if (stop) return { kind: "stop", matched: stop.matched, reason: `The message says ${stop.what}, so we never contact this person again.` };

  // The model's reading. If it fails, the word checks below still protect the rules.
  let classification: Classification | null = null;
  let classifyProblem: string | null = null;
  try {
    classification = await deps.classify({ text: input.text, offered: input.offered, lastOutbound: input.lastOutbound, now: input.now });
  } catch (error) {
    classifyProblem = messageOf(error);
  }
  const intent = classification?.intent ?? null;

  // 2. "Are you a bot?" is always answered honestly, even if the model missed it.
  if (asksIfBot(input.text) || intent === "asks_if_bot") {
    return checkedReply({
      firstName: input.firstName,
      action: "disclose_ai",
      body: wrapReply(input.firstName, disclosureText()),
      offeredSlots: [],
      reason: "The prospect asked whether they are talking to a person, so the assistant says it is an AI and offers a person.",
      classification,
    });
  }

  // 3. A price question never gets a number. (Someone who picks a time is booked first.)
  if (intent !== "picks_time" && (mentionsPrice(input.text) || intent === "asks_price")) {
    return replyWithTimes(
      deps,
      input,
      "decline_price",
      "The prospect asked about price. The assistant gives no number, says pricing is covered on the intro call and offers times.",
      classification,
      declinePriceText,
      "Pricing depends on each brand's setup, so it is best covered on a short intro call with the Ledgerwise team. Would you be open to one? Tell me what works for you and I'll find a time.",
    );
  }

  // 4. Topics Ledgerwise lists as "always hand to a human".
  const topic = findHandoffTopic(input.text);
  if (topic) return handoff(`The message is about ${topic}, which always goes to a person.`, wrapReply(input.firstName, suggestedDraft("other")), classification);

  // 5. Anything below needs the model's reading.
  if (!classification || !intent) {
    return handoff(`The AI could not read this message (${classifyProblem ?? "no answer"}), so a person should look.`, wrapReply(input.firstName, suggestedDraft("other")), null);
  }
  if (intent === "out_of_office") return handoff("The prospect is out of office. Nothing is sent now.", wrapReply(input.firstName, suggestedDraft("out_of_office")), classification);
  if (intent === "wrong_person") return handoff("The prospect says someone else is the right contact. A person should follow up.", wrapReply(input.firstName, suggestedDraft("wrong_person")), classification);
  if (intent === "other") return handoff("The assistant could not tell what this message is about.", wrapReply(input.firstName, suggestedDraft("other")), classification);
  if (classification.confidence < MIN_CONFIDENCE) {
    return handoff(`The assistant is not sure what the prospect means (confidence ${Math.round(classification.confidence * 100)}%).`, wrapReply(input.firstName, suggestedDraft("other")), classification);
  }

  if (intent === "wants_meeting") {
    return replyWithTimes(deps, input, "offer_times", "The prospect is open to a call, so the assistant offers three free times.", classification, (slots) => offerTimesText(slots), "Happy to set up a call. What days and times work for you?");
  }

  if (intent === "picks_time") {
    let picked: Awaited<ReturnType<typeof pickedSlot>>;
    try {
      picked = await pickedSlot(deps, input, classification);
    } catch (error) {
      return handoff(`The calendar could not be read (${messageOf(error)}), so the time was not booked.`, wrapReply(input.firstName, suggestedDraft("other")), classification);
    }
    if ("slot" in picked) return { kind: "book", slotIso: picked.slot, reason: "The prospect chose a free time, so the assistant books it.", classification };
    if ("notFree" in picked) {
      return replyWithTimes(deps, input, "offer_times", "The time the prospect named is not free, so the assistant offers three free times instead.", classification, timeNotFreeText, "That time isn't available. What other days and times work for you?");
    }
    return handoff("The prospect seems to pick a time, but it is not clear which one.", wrapReply(input.firstName, suggestedDraft("other")), classification);
  }

  // question or objection: answer ONLY from the knowledge base.
  let produced: Awaited<ReturnType<typeof produceAnswer>>;
  try {
    produced = await produceAnswer({
      write: (problems) => deps.writeAnswer({ text: input.text, kbText: deps.kb.raw, problems }),
      kb: deps.kb,
      firstName: input.firstName,
    });
  } catch (error) {
    return handoff(`The AI could not write an answer (${messageOf(error)}), so a person should reply.`, wrapReply(input.firstName, suggestedDraft("other")), classification);
  }
  if (!produced.ok) return handoff(produced.reason, wrapReply(input.firstName, suggestedDraft("other")), classification);
  return checkedReply({
    firstName: input.firstName,
    action: "answer",
    body: produced.body,
    offeredSlots: [],
    kbIds: produced.kbIds,
    reason: `Answered from the approved knowledge base (${produced.kbIds.join(", ")}).`,
    classification,
  });
}

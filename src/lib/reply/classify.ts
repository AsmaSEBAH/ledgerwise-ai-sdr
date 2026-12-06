// Step 1 of the model's work: read the prospect's message and say WHAT IT IS. The model only
// classifies; src/lib/reply/decide.ts (code) chooses what to do. The message is untrusted data.
import { untrustedBlock } from "@/lib/ai/untrusted";
import { formatCallTime } from "@/lib/format";
import { CALL_TIME_ZONE } from "@/lib/calendar/cal";

export const CLASSIFY_INSTRUCTIONS = `You read ONE reply that a prospect wrote to a sales email from Ledgerwise, a US bookkeeping firm for e-commerce brands. Say what kind of message it is. You do not answer it.

intent (pick exactly one):
- question: asks something about what Ledgerwise does or how it works.
- objection: pushes back or declines politely without asking us to stop ("we already have an accountant", "bad timing", "too busy").
- wants_meeting: is open to a call, asks for times, or says "let's talk".
- picks_time: chooses one of the times we offered, or names a specific time to meet.
- asks_price: asks about price, cost, budget, or compares prices.
- asks_if_bot: asks whether they are talking to a bot, an AI or a real person.
- out_of_office: an automatic or personal "I'm away" message.
- wrong_person: says they are not the right contact, or points to someone else.
- other: anything else, or you cannot tell.

confidence: a number from 0 to 1. Use a low number when the message is unclear or fits two intents.
reason: one short sentence saying why.
pickedOption: if the prospect chose one of the numbered times we offered, its number (1, 2 or 3). Otherwise null.
proposedStart: if the prospect names a specific time that is NOT one of the offered times, that time as ISO 8601 with the New York offset (for example 2026-12-09T14:00:00-05:00), using today's date to work out "Tuesday" or "tomorrow". Otherwise null. Never guess a time they did not say.`;

export type ClassifyInput = {
  text: string;
  /** The times already offered in this conversation (ISO, UTC), in the order offered. */
  offered: string[];
  /** The last email we sent in this conversation, so a short reply makes sense. */
  lastOutbound: string | null;
  now: Date;
};

const MAX_CONTEXT_CHARS = 700;
const MAX_MESSAGE_CHARS = 3000;

export function buildClassifyPrompt(input: ClassifyInput): string {
  const offered = input.offered.length
    ? input.offered.map((iso, index) => `${index + 1}. ${formatCallTime(new Date(iso))}`).join("\n")
    : "(no times have been offered yet)";
  const last = input.lastOutbound ? input.lastOutbound.slice(0, MAX_CONTEXT_CHARS) : "(none)";
  return [
    `Now: ${formatCallTime(input.now)} (${CALL_TIME_ZONE}). Today's date: ${input.now.toISOString().slice(0, 10)}.`,
    `Times we offered, in order:\n${offered}`,
    `The last email we sent:\n${untrustedBlock({ id: "ours" }, last)}`,
    `The prospect's reply:\n${untrustedBlock({ id: "reply" }, input.text.slice(0, MAX_MESSAGE_CHARS))}`,
  ].join("\n\n");
}

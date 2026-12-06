// Checks on every reply BEFORE it is sent. Pure functions: the Ledgerwise rules, in code.
import type { CheckResult } from "@/lib/db/schema";
import { SIGNATURE, noPriceCheck, wordCount } from "@/lib/write/validators";

/** Ways of saying "I am a person". The assistant must never claim to be human. */
const HUMAN_CLAIMS: RegExp[] = [
  /\bI(?:'m|’m| am)\s+(?:a\s+)?(?:real\s+|actual\s+|live\s+)?(?:human|person|man|woman)\b/i,
  /\bI(?:'m|’m| am)\s+not\s+(?:a\s+)?(?:bot|robot|ai|artificial|automated|machine|computer)\b/i,
  /\b(?:this is|you(?:'re|’re| are) (?:talking|speaking|chatting) (?:to|with))\s+(?:a\s+)?(?:real\s+)?(?:human|person)\b/i,
  /\bnot\s+an?\s+(?:ai|bot|robot|automated)\b/i,
  /\bI\s+(?:personally\s+)?(?:wrote|typed)\s+this\s+(?:myself|by hand)\b/i,
  /\bI(?:'m|’m| am)\s+Sam\b/i,
  /\bmy name is Sam\b/i,
];

export function notHumanCheck(text: string): CheckResult {
  const hit = HUMAN_CLAIMS.map((pattern) => pattern.exec(text)).find(Boolean);
  return hit
    ? { check: "not_human", passed: false, detail: `It claims to be a person ("${hit[0]}"). The assistant must say it is an AI assistant.` }
    : { check: "not_human", passed: true };
}

/** The reply to "are you a bot?" must say it is an AI assistant, and offer a person. */
export function aiDisclosureCheck(text: string): CheckResult {
  const says = /\bAI assistant\b/i.test(text);
  const offersPerson = /\b(?:person|human|take over|join)\b/i.test(text);
  return says && offersPerson
    ? { check: "ai_disclosure", passed: true }
    : { check: "ai_disclosure", passed: false, detail: "When asked whether it is a bot, the reply must say it is an AI assistant working with the Ledgerwise team and offer a person." };
}

export const MAX_REPLY_WORDS = 170;

export type ReplyContext = {
  /** The prospect asked whether they are talking to a bot or a person. */
  askedIfBot: boolean;
  /** An assistant reply must carry the signature. A human's reply is not checked for it. */
  requireSignature: boolean;
};

/** Everything an outgoing reply must pass. A failure means the reply is not sent and a person is asked. */
export function validateReply(body: string, context: ReplyContext): CheckResult[] {
  const results: CheckResult[] = [noPriceCheck(body), notHumanCheck(body)];
  if (context.askedIfBot) results.push(aiDisclosureCheck(body));
  if (context.requireSignature) {
    results.push(
      body.includes(SIGNATURE)
        ? { check: "signature", passed: true }
        : { check: "signature", passed: false, detail: `The reply must be signed "${SIGNATURE}".` },
    );
    const words = wordCount(body);
    results.push(
      words > MAX_REPLY_WORDS
        ? { check: "length", passed: false, detail: `The reply has ${words} words; replies must stay under ${MAX_REPLY_WORDS}.` }
        : { check: "length", passed: true },
    );
  }
  return results;
}

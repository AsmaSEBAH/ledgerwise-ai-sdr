// The stop guard: a deterministic keyword check that runs BEFORE any model is asked anything.
// "Stop / unsubscribe / not interested" must never depend on an AI's judgement (Ledgerwise rule).
//
// The list is deliberately wide. A false alarm only means a person re-adds the contact; a missed
// stop would break the rule. Pure: no database, no model.

/** One way of asking us to go away. `what` is plain English, for the audit log. */
const STOP_PATTERNS: { pattern: RegExp; what: string }[] = [
  // "non-stop" and "unstoppable" are not requests: the word must stand on its own.
  { pattern: /(?<![\w-])stop(?![\w-])/, what: '"stop"' },
  { pattern: /\bun-?subscribe/, what: '"unsubscribe"' },
  { pattern: /\bopt(?:ed|ing)?[\s-]?out\b/, what: '"opt out"' },
  { pattern: /\bopt\s+(?:me|us|my|our)\s+out\b/, what: '"opt me out"' },
  { pattern: /\bremove\s+(?:me|us|my|our)\b/, what: '"remove me"' },
  { pattern: /\btake\s+(?:me|us|my|our)\s+(?:\w+\s+)?off\b/, what: '"take me off"' },
  { pattern: /\bdelete\s+(?:me|us|my|our)\b/, what: '"delete me"' },
  { pattern: /\bnot\s+(?:really\s+|at\s+all\s+|currently\s+|that\s+)?interested\b/, what: '"not interested"' },
  { pattern: /\bno\s+interest\b/, what: '"no interest"' },
  { pattern: /\bno,?\s+thank\s?(?:you|s)\b/, what: '"no thanks"' },
  { pattern: /\b(?:do\s*n['’]?t|do\s+not|please\s+do\s+not|never)\s+(?:\w+\s+)?(?:email|e-mail|contact|message|write|call|text|reach|send|bother)\b/, what: '"don\'t email me"' },
  { pattern: /\bno\s+more\s+(?:e-?mails?|messages?|follow[\s-]?ups?|outreach)\b/, what: '"no more emails"' },
  { pattern: /\bleave\s+(?:me|us)\s+alone\b/, what: '"leave me alone"' },
  { pattern: /\bspam(?:my|ming)?\b/, what: '"spam"' },
  { pattern: /\b(?:harass(?:ing|ment)?|cease\s+and\s+desist)\b/, what: "a harassment or legal demand" },
  { pattern: /\b(?:gdpr|ccpa|can-?spam)\b/, what: "a privacy-law demand" },
];

/** Straight quotes, lower case, single spaces: so "Don’t   EMAIL me" and "don't email me" match alike. */
export function normalizeMessage(text: string): string {
  return text.toLowerCase().replace(/[’‘`´]/g, "'").replace(/\s+/g, " ").trim();
}

export type StopHit = { matched: string; what: string };

/** The first stop request found in the message, or null. */
export function checkStop(text: string): StopHit | null {
  const message = normalizeMessage(text);
  for (const { pattern, what } of STOP_PATTERNS) {
    const match = pattern.exec(message);
    if (match) return { matched: match[0], what };
  }
  return null;
}

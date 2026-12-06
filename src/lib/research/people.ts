// Rules for contacts: who counts as a decision maker, and whether a quote really supports the
// role we claim for them. Pure functions.
import { CONTACT_ROLE_WORDS } from "@/lib/qualify/rubric";
import { normalizeForMatch } from "./verify-quote";

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Whole-word match; a plural also counts ("co-founders" contains "co-founder"). */
function containsWord(text: string, word: string): boolean {
  return new RegExp(`(?<![a-z0-9])${escapeRegExp(word)}s?(?![a-z0-9])`).test(text);
}

// Role words that mean the same thing: a quote saying "Chief Executive Officer" proves "CEO".
const SAME_ROLE: string[][] = [
  ["ceo", "chief executive"],
  ["coo", "chief operating"],
  ["cfo", "chief financial"],
  ["co-founder", "cofounder"],
];

function sameRoleWords(word: string): string[] {
  return SAME_ROLE.find((group) => group.includes(word)) ?? [word];
}

/** The role words (from the rubric) that appear in this text. */
function roleWordsIn(text: string): string[] {
  const normalized = normalizeForMatch(text);
  return CONTACT_ROLE_WORDS.filter((word) => containsWord(normalized, word));
}

/** Is this role one we want to contact: founder, owner, CEO, COO, operations or finance lead? */
export function roleMatches(role: string): boolean {
  return roleWordsIn(role).length > 0;
}

/**
 * "Michael Segal founded Skylight" proves "founder" as well as the noun does, but only when the
 * verb sits right next to the name: "<name> founded" or "founded by <name>". A loose sentence such
 * as "<name> joined Skylight, founded in 2014" does not count. `coOnly`: the claim is "co-founder".
 */
function namedAsFounder(quote: string, name: string, coOnly: boolean): boolean {
  const text = normalizeForMatch(quote);
  const person = escapeRegExp(normalizeForMatch(name));
  const verb = coOnly ? "co-?founded" : "(?:co-?)?founded";
  return new RegExp(`(?<![a-z0-9])${person},? ${verb}(?![a-z0-9])|(?<![a-z0-9])${verb} by ${person}(?![a-z0-9])`).test(text);
}

/**
 * Does the quote back up the role we claim? Every role word in the claimed role must also appear
 * in the quote: a quote saying "founder" cannot prove "Founder & CEO". With the person's name, the
 * verb "founded" next to the name also proves "founder".
 */
export function roleSupportedByQuote(role: string, quote: string, name?: string): boolean {
  const claimed = roleWordsIn(role);
  if (claimed.length === 0) return false;
  const normalizedQuote = normalizeForMatch(quote);
  return claimed.every((word) => {
    if (sameRoleWords(word).some((form) => containsWord(normalizedQuote, form))) return true;
    if (!name) return false;
    if (word === "founder") return namedAsFounder(quote, name, false);
    if (word === "co-founder" || word === "cofounder") return namedAsFounder(quote, name, true);
    return false;
  });
}

/** Lower is better: owners first, then operations, then finance. Used to pick the main contact. */
export function rolePriority(role: string): number {
  const words = roleWordsIn(role);
  const has = (...candidates: string[]) => candidates.some((word) => words.includes(word));
  if (has("founder", "co-founder", "cofounder", "owner", "ceo", "chief executive")) return 0;
  if (has("coo", "chief operating", "operations")) return 1;
  return 2;
}

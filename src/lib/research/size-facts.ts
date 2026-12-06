// The model reads pages and proposes size facts ("about 250 employees", "$300M in revenue").
// Before such a fact is saved, code checks that the verified quote really says it: the right kind
// of words, and the very number the model claims. Pure functions, no network, no database.
import type { SizeDetail } from "@/lib/db/schema";
import { normalizeForMatch } from "./verify-quote";

export type SizeKind = SizeDetail["kind"];

/**
 * One number found in a quote.
 * - `rangeLow` is set on the TOP of a range ("200" in "51-200"), `rangeHigh` on the LOW end ("51").
 * - `orMore` is set when the source says "or more": "$10M+", "1,000+", "over 500", "hundreds of".
 */
export type Amount = { value: number; rangeLow: number | null; rangeHigh: number | null; orMore: boolean };

const SCALES: Record<string, number> = {
  k: 1e3,
  thousand: 1e3,
  m: 1e6,
  mm: 1e6,
  mn: 1e6,
  million: 1e6,
  b: 1e9,
  bn: 1e9,
  billion: 1e9,
};

// "hundreds of employees" means at least 200 ("or more"); we keep the lowest number the words can mean.
const WORD_AMOUNTS: Record<string, number> = { dozens: 24, hundreds: 200, thousands: 2000 };

// "$1,200", "300", "1.5 million", "$300M", "10k". The "$" is part of the match so that in
// "$1M-$5M" only the dash sits between the two amounts. The scale is read by scaleAfter().
const NUMBER = /(\$\s?)?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)/g;
const RANGE_JOIN = /^\s*(?:-|to)\s*$/;
// "10M+", "1,000+ employees", "500 or more", "over 500", "more than $20 million".
const OR_MORE_AFTER = /^\s?(?:\+|or more|and (?:up|above|more)|plus)/;
const OR_MORE_BEFORE = /(?:over|more than|at least|above|exceeding|upwards of|>)\s*$/;

/**
 * The scale written right after a number, and how many characters it takes.
 * "5 million" and "300M" are scales; "300 more" is not. Data sites often glue words together
 * ("$38.1Mper year"): after a dollar amount, a letter scale counts even when a word follows it.
 */
function scaleAfter(rest: string, money: boolean): { scale: number; length: number } | null {
  const word = /^\s?(thousand|million|billion)(?![a-z])/.exec(rest);
  if (word) return { scale: SCALES[word[1]], length: word[0].length };
  const letters = /^\s?(mm|mn|bn|k|m|b)(?![a-z])/.exec(rest) ?? (money ? /^(mm|mn|bn|k|m|b)/.exec(rest) : null);
  return letters ? { scale: SCALES[letters[1]], length: letters[0].length } : null;
}

/** Every number in the text, with its scale ("million") applied. Lowercase, normalized text. */
export function amountsIn(text: string): Amount[] {
  const found: { base: number; scale: number | null; start: number; end: number; orMore: boolean }[] = [];
  for (const match of text.matchAll(NUMBER)) {
    const base = Number(match[2].replace(/,/g, ""));
    if (!Number.isFinite(base)) continue;
    const end = match.index + match[0].length;
    const scale = scaleAfter(text.slice(end), Boolean(match[1]));
    const itemEnd = end + (scale?.length ?? 0);
    const orMore =
      OR_MORE_AFTER.test(text.slice(itemEnd)) || OR_MORE_BEFORE.test(text.slice(Math.max(0, match.index - 20), match.index));
    found.push({ base, scale: scale?.scale ?? null, start: match.index, end: itemEnd, orMore });
  }

  const amounts: Amount[] = found.map((item) => ({
    value: item.base * (item.scale ?? 1),
    rangeLow: null,
    rangeHigh: null,
    orMore: item.orMore,
  }));
  // "51-200" or "$1M to $5M": the second number is the top of a range that starts at the first.
  for (let i = 0; i + 1 < found.length; i++) {
    const [low, high] = [found[i], found[i + 1]];
    if (!RANGE_JOIN.test(text.slice(low.end, high.start))) continue;
    // "1-5 million": the scale written after the second number applies to the first one too.
    const lowValue = low.base * (low.scale ?? high.scale ?? 1);
    const highValue = amounts[i + 1].value;
    // Both ends know the whole range, so whichever number the model names, code keeps all of it.
    amounts[i] = { value: lowValue, rangeLow: null, rangeHigh: highValue, orMore: false };
    amounts[i + 1] = { value: highValue, rangeLow: lowValue, rangeHigh: null, orMore: false };
  }

  for (const [word, value] of Object.entries(WORD_AMOUNTS)) {
    if (new RegExp(`\\b${word}\\b`).test(text)) amounts.push({ value, rangeLow: null, rangeHigh: null, orMore: true });
  }
  return amounts;
}

/** Same number, allowing for rounding ("$1.2 billion" vs 1,200,000,000). */
function sameNumber(a: number, b: number): boolean {
  return Math.abs(a - b) <= Math.max(1, Math.abs(b) * 0.01);
}

// "(?<![a-z])" rather than "\b" at the start: data sites glue numbers and words ("152employees").
const PEOPLE_WORDS = /(?<![a-z])(employees?|employs|employing|staff|people|team|headcount|workers?|associates|workforce)\b/;
const REVENUE_WORDS = /(?<![a-z])(revenues?|sales|turnover|run[- ]?rate|arr|gmv)\b/;
const PUBLIC_WORDS = /\b(publicly[- ]traded|public company|publicly listed|nyse|nasdaq|stock exchange|ipo|went public|ticker)\b/;
const OWNED_WORDS = /\b(acquired|acquisition|acquires|bought by|purchased by|owned by|subsidiary|a division of|part of)\b/;

/**
 * `value` is the number the size decision uses: for a range, the LOWER end, so an estimate like
 * "51-200 employees" can never make a company look bigger than the page says. `high` and `orMore`
 * keep the rest of what the source wrote, so the app can show it as written ("51-200", "$10M+").
 */
export type SizeFactCheck =
  | { ok: true; value: number | null; high: number | null; orMore: boolean }
  | { ok: false; reason: string };

/** Does the quote support this size fact? */
export function checkSizeFact(kind: SizeKind, claimed: number | null, quote: string): SizeFactCheck {
  const text = normalizeForMatch(quote);

  if (kind === "public_company") {
    return PUBLIC_WORDS.test(text)
      ? { ok: true, value: null, high: null, orMore: false }
      : { ok: false, reason: "the quote does not say the company is publicly traded" };
  }
  if (kind === "owned_by_large_group") {
    return OWNED_WORDS.test(text)
      ? { ok: true, value: null, high: null, orMore: false }
      : { ok: false, reason: "the quote does not say who owns the company" };
  }

  const words = kind === "employees" ? PEOPLE_WORDS : REVENUE_WORDS;
  if (!words.test(text)) {
    return { ok: false, reason: kind === "employees" ? "the quote does not talk about employees" : "the quote does not talk about revenue or sales" };
  }
  if (claimed === null || !Number.isFinite(claimed) || claimed <= 0) return { ok: false, reason: "no number was given" };

  const match = amountsIn(text).find((amount) => sameNumber(claimed, amount.value));
  if (!match) return { ok: false, reason: "the number is not in the quote" };
  const low = match.rangeLow ?? match.value;
  const high = match.rangeHigh ?? (match.rangeLow !== null ? match.value : null);
  return { ok: true, value: low, high, orMore: match.orMore };
}

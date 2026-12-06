// The rule "never claim anything untrue about a company" starts here.
// A fact may be used only if its quote really appears in the text of the page we fetched.
// The model proposes the quote; this code checks it. Pure functions, no network, no database.

/**
 * Makes two texts comparable: same case, same spacing, same kind of quote marks and dashes.
 * Real pages and model answers differ in these details even when the words are identical.
 */
export function normalizeForMatch(text: string): string {
  return text
    .normalize("NFKC") // e.g. non-breaking spaces and full-width letters become plain ones
    .toLowerCase()
    .replace(/[​-‍⁠﻿­]/g, "") // invisible characters
    .replace(/[‘’‚‛′´`]/g, "'")
    .replace(/[“”„‟″«»]/g, '"')
    .replace(/[‐-―−]/g, "-") // hyphen, non-breaking hyphen, en dash, em dash, minus
    .replace(/…/g, "...")
    .replace(/\s*&\s*/g, " and ") // "Heart & Soil" and "Heart and Soil" are the same name
    .replace(/\s+/g, " ")
    .trim();
}

export const MIN_QUOTE_LENGTH = 12; // shorter text proves nothing ("Texas" appears on many pages)
export const MAX_QUOTE_LENGTH = 600;
export const MAX_DISTANCE_FROM_COMPANY_NAME = 800; // characters, for pages not written by the company

export type QuoteCheck = { verified: true } | { verified: false; reason: string };

export type VerifyOptions = {
  /** The quote must contain this text too (for a person: their name). */
  mustContain?: string;
  /**
   * For pages written by someone else (a news article listing many brands): the quote must sit
   * close to a mention of the company, so a fact about another brand is not credited to this one.
   */
  nearCompany?: { names: string[]; maxDistance?: number };
};

/** Removes marks the model sometimes adds around a quote: "…" quotation marks and "..." at the ends. */
function cleanQuote(quote: string): string {
  let text = normalizeForMatch(quote);
  for (const mark of ['"', "'"]) {
    if (text.length > 1 && text.startsWith(mark) && text.endsWith(mark)) {
      text = text.slice(1, -1).trim();
    }
  }
  return text.replace(/^\.{3}\s*/, "").replace(/\s*\.{3}$/, "").trim();
}

function allPositions(haystack: string, needle: string): number[] {
  const positions: number[] = [];
  if (!needle) return positions;
  for (let from = haystack.indexOf(needle); from !== -1; from = haystack.indexOf(needle, from + 1)) {
    positions.push(from);
  }
  return positions;
}

/** A piece of the (normalized) page: where it starts and ends. */
type Span = readonly [start: number, end: number];

/**
 * The page without its spaces, and where each remaining character sat in the page. Data sites glue
 * words together ("26Employees", "$3.6Mper year"), so a quote copied with normal spaces only matches
 * the page when spaces are ignored. ONLY spaces are ignored: every other character of the quote must
 * still appear on the page, in the same order.
 */
type Squashed = { text: string; origin: number[] };

function squash(text: string): Squashed {
  const origin: number[] = [];
  const kept: string[] = [];
  for (let i = 0; i < text.length; i++) {
    // A space between two digits stays: "2 6" must never become the number 26.
    const betweenDigits = /\d/.test(text[i - 1] ?? "") && /\d/.test(text[i + 1] ?? "");
    if (text[i] === " " && !betweenDigits) continue;
    kept.push(text[i]);
    origin.push(i);
  }
  return { text: kept.join(""), origin };
}

/**
 * Every place where `needle` appears on the page, as spans of the page itself. With `loose` (the
 * squashed page) and no exact match, spaces are ignored; the spans are mapped back to the page's own
 * positions, so distances stay measured in real characters.
 */
function spansOf(page: string, needle: string, loose: Squashed | null): Span[] {
  if (!needle) return [];
  const exact = allPositions(page, needle).map((start) => [start, start + needle.length] as const);
  if (exact.length > 0 || !loose) return exact;
  const squashedNeedle = squash(needle).text;
  if (!squashedNeedle) return [];
  return allPositions(loose.text, squashedNeedle).map(
    (start) => [loose.origin[start], loose.origin[start + squashedNeedle.length - 1] + 1] as const,
  );
}

/** Is any copy of the quote close to any mention of the company? */
function isNearCompany(page: string, quoteSpans: Span[], names: string[], maxDistance: number, loose: Squashed | null): boolean {
  for (const rawName of names) {
    for (const [start, end] of spansOf(page, normalizeForMatch(rawName), loose)) {
      for (const [quoteStart, quoteEnd] of quoteSpans) {
        const distance = Math.max(quoteStart - end, start - quoteEnd, 0);
        if (distance <= maxDistance) return true;
      }
    }
  }
  return false;
}

/** Checks one quote against the saved text of the page it was taken from. */
export function verifyQuote(quote: string, pageText: string, options: VerifyOptions = {}): QuoteCheck {
  const wanted = cleanQuote(quote);
  if (wanted.length < MIN_QUOTE_LENGTH) return { verified: false, reason: "the quote is too short to prove anything" };
  if (wanted.length > MAX_QUOTE_LENGTH) return { verified: false, reason: "the quote is too long" };

  const page = normalizeForMatch(pageText);
  let quoteSpans = spansOf(page, wanted, null);
  // Not found as written: try again ignoring spaces (built only when needed, pages can be long).
  let loose: Squashed | null = null;
  if (quoteSpans.length === 0) {
    loose = squash(page);
    quoteSpans = spansOf(page, wanted, loose);
  }
  if (quoteSpans.length === 0) return { verified: false, reason: "the quote was not found on the page" };

  if (options.mustContain && !wanted.includes(normalizeForMatch(options.mustContain))) {
    return { verified: false, reason: "the person's name is not in the quote" };
  }

  if (options.nearCompany) {
    const { names, maxDistance = MAX_DISTANCE_FROM_COMPANY_NAME } = options.nearCompany;
    if (!isNearCompany(page, quoteSpans, names, maxDistance, loose)) {
      return { verified: false, reason: "the quote is not close to a mention of the company on that page" };
    }
  }
  return { verified: true };
}

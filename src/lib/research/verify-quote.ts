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

/** Is any copy of the quote close to any mention of the company? */
function isNearCompany(page: string, quote: string, names: string[], maxDistance: number): boolean {
  const quoteSpans = allPositions(page, quote).map((start) => [start, start + quote.length] as const);
  for (const rawName of names) {
    const name = normalizeForMatch(rawName);
    for (const start of allPositions(page, name)) {
      const end = start + name.length;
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
  if (!page.includes(wanted)) return { verified: false, reason: "the quote was not found on the page" };

  if (options.mustContain && !wanted.includes(normalizeForMatch(options.mustContain))) {
    return { verified: false, reason: "the person's name is not in the quote" };
  }

  if (options.nearCompany) {
    const { names, maxDistance = MAX_DISTANCE_FROM_COMPANY_NAME } = options.nearCompany;
    if (!isNearCompany(page, wanted, names, maxDistance)) {
      return { verified: false, reason: "the quote is not close to a mention of the company on that page" };
    }
  }
  return { verified: true };
}

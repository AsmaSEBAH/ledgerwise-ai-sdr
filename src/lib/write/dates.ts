// Dates in first emails. Pure functions: no database, no model.
//
// Why this exists: a fact that was true when a page was written can be false today. An article from
// March 2025 that says "plans to sell 50 products in Target by the end of this year" is about 2025,
// but an email written later would read "this year" as the current year. So an email may not use
// words that depend on today's date. It must either date the statement ("In March 2025, ...") or
// leave the claim out. These checks are the guarantee; the prompt only helps the model get it right.
import type { CheckResult } from "@/lib/db/schema";

// ---------- Writing a source date ----------

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/**
 * "March 2025". UTC on purpose: the date is the one the source gave, and a date such as
 * 2025-03-01 must not turn into February when it is shown in New York.
 */
export function monthYear(date: Date): string {
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCFullYear()}`;
}

/** What the model is shown as a fact's date: "March 2025", or "unknown". */
export function sourceDateText(publishedAt: Date | null): string {
  return publishedAt && !Number.isNaN(publishedAt.getTime()) ? monthYear(publishedAt) : "unknown";
}

/**
 * The text a draft's numbers and dates are checked against: the fact, its exact words and its
 * source date. The date is included so "In March 2025, ..." is allowed when the source is dated March 2025.
 */
export function evidenceTextOf(row: { fact: string; quote: string; publishedAt: Date | null; sourceUrl?: string }): string {
  const date = sourceDateText(row.publishedAt);
  // The site's name may be said ("TechCrunch reported ..."), so it is part of what a sentence may use.
  const site = row.sourceUrl ? ` Source: ${sourceSite(row.sourceUrl)}.` : "";
  return date === "unknown" ? `${row.fact} ${row.quote}${site}` : `${row.fact} ${row.quote} Source date: ${date}.${site}`;
}

/** "https://www.techcrunch.com/2026/x" → "techcrunch.com". */
function sourceSite(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

// ---------- Words that depend on today's date ----------

const UNITS = "(?:year|month|week|quarter|season|summer|winter|spring|fall|autumn|decade|holiday season)";

// Every pattern finds one way of saying "relative to now". The list is deliberately strict: a false
// alarm only means "write it again, or ask a person", while a missed one can leave an email that is
// false by the time it is read. "Every month" and "monthly" are NOT here: they say nothing about when.
// "just" is not here either, because the stop line says "just reply 'stop'".
const RELATIVE_TIME: RegExp[] = [
  new RegExp(`\\b(?:this|next|last|previous|coming|upcoming)\\s+${UNITS}s?\\b`, "gi"),
  new RegExp(`\\b(?:past|last|next|coming)\\s+(?:few\\s+|couple\\s+of\\s+|several\\s+|\\d+\\s+)${UNITS}s?\\b`, "gi"),
  new RegExp(`\\bin\\s+the\\s+(?:past|last|next|coming)\\s+${UNITS}s?\\b`, "gi"),
  new RegExp(`\\bend\\s+of\\s+(?:the\\s+|this\\s+|next\\s+|last\\s+)?${UNITS}\\b`, "gi"),
  /\byear[- ]end\b/gi,
  /\byear[- ]to[- ]date\b/gi,
  /\bytd\b/gi,
  /\bago\b/gi,
  /\b(?:recent|recently|lately|currently|presently|nowadays|now|today|tonight|tomorrow|yesterday|soon|upcoming|forthcoming|imminent|newly|latest)\b/gi,
  /\b(?:at the moment|right now|these days|at present|as of now|as of today)\b/gi,
];

const MONTH_NAMES = MONTHS.join("|");
// "in March", "since March", "on March 12": a month with no year does not say WHICH March.
// Matched case-insensitively for the preposition only (checked in code), so "may" the verb is not a month.
const MONTH_WITHOUT_YEAR = new RegExp(
  `\\b(?:in|since|by|during|until|till|from|on|last|next|early|late|mid|this)[- ]+(${MONTH_NAMES})\\b(?!\\s+(?:\\d{1,2}(?:st|nd|rd|th)?,?\\s+)?(?:19|20)\\d{2}\\b)`,
  "gi",
);

/** The words and phrases in the text that depend on today's date, as written, without repeats. */
export function findRelativeTime(text: string): string[] {
  const found: string[] = [];
  for (const pattern of RELATIVE_TIME) {
    for (const match of text.matchAll(pattern)) found.push(match[0].toLowerCase().replace(/\s+/g, " "));
  }
  for (const match of text.matchAll(MONTH_WITHOUT_YEAR)) {
    // "May" must be written with a capital letter to count as the month.
    if (/^[A-Z]/.test(match[1])) found.push(`${match[0].replace(/\s+/g, " ")} (no year)`);
  }
  return [...new Set(found)];
}

/**
 * Rule: no word that depends on today's date, even when a date appears next to it. "In March 2025
 * ... by the end of this year" still points at the wrong year, which is the exact mistake this
 * rule exists for. The fixed stop line is left out of the scan.
 */
export function relativeTimeCheck(text: string, ignore: string[] = []): CheckResult {
  const scanned = ignore.reduce((rest, fixed) => rest.split(fixed).join(" "), text);
  const found = findRelativeTime(scanned);
  if (found.length === 0) return { check: "no_relative_time", passed: true };
  return {
    check: "no_relative_time",
    passed: false,
    detail:
      `It uses ${found.map((phrase) => `"${phrase}"`).join(", ")}, which depends on today's date and can become false. ` +
      `Write the exact date from the source instead (for example "In March 2025, …") or leave the claim out.`,
  };
}

// ---------- Dates the model wrote must be dates the sources show ----------

const MONTH_NUMBERS: Record<string, number> = Object.fromEntries(
  MONTHS.flatMap((name, index) => [
    [name.toLowerCase(), index],
    [name.slice(0, 3).toLowerCase(), index],
  ]),
);
MONTH_NUMBERS.sept = 8;

const MONTH_AND_YEAR = new RegExp(`\\b(${MONTH_NAMES}|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\\.?\\s+(?:\\d{1,2}(?:st|nd|rd|th)?,?\\s+)?((?:19|20)\\d{2})\\b`, "gi");

/** Every month and year written in a text, as "2025-03" (month counted from 0 before it is joined). */
export function monthYearsIn(text: string): string[] {
  const found: string[] = [];
  for (const match of text.matchAll(MONTH_AND_YEAR)) {
    const month = MONTH_NUMBERS[match[1].toLowerCase()];
    if (month !== undefined) found.push(`${match[2]}-${String(month + 1).padStart(2, "0")}`);
  }
  return [...new Set(found)];
}

/** "2025-03" → "March 2025", for the message. */
const speak = (key: string) => {
  const [year, month] = key.split("-");
  return `${MONTHS[Number(month) - 1]} ${year}`;
};

/**
 * Every "Month Year" the model wrote must appear in the facts it cites (in their words or as their
 * source date). Otherwise a draft could invent a date, which is as untrue as inventing a number.
 */
export function datesMatchSourcesCheck(modelText: string, citedEvidenceText: string[]): CheckResult {
  const allowed = new Set(citedEvidenceText.flatMap((text) => monthYearsIn(text)));
  const wrong = monthYearsIn(modelText).filter((key) => !allowed.has(key));
  if (wrong.length === 0) return { check: "dates_match_sources", passed: true };
  return {
    check: "dates_match_sources",
    passed: false,
    detail: `It gives the date ${wrong.map((key) => `"${speak(key)}"`).join(", ")}, which none of the cited facts or their sources show. Use the date shown with the fact.`,
  };
}

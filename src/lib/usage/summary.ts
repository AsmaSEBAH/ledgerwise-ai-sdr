// Numbers and words for the "Usage and cost" part of Settings. Pure: no database.
//
// "This month" is the calendar month in New York time, like every other time on screen. Times are
// stored in UTC, so the start of the month is worked out in New York and converted back.

const NEW_YORK_PARTS = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  hourCycle: "h23",
});

function newYorkParts(date: Date): { year: number; month: number; day: number; hour: number } {
  const parts = Object.fromEntries(NEW_YORK_PARTS.formatToParts(date).map((part) => [part.type, Number(part.value)]));
  return { year: parts.year, month: parts.month, day: parts.day, hour: parts.hour };
}

/** The first moment of the month that `now` is in, in New York (midnight on the 1st), as a UTC instant. */
export function startOfMonthNewYork(now: Date): Date {
  const { year, month } = newYorkParts(now);
  // New York is 4 or 5 hours behind UTC depending on daylight saving time: try both, keep the one
  // that really is midnight on the 1st there.
  for (const offsetHours of [5, 4]) {
    const candidate = new Date(Date.UTC(year, month - 1, 1, offsetHours));
    const there = newYorkParts(candidate);
    if (there.day === 1 && there.hour === 0 && there.month === month) return candidate;
  }
  return new Date(Date.UTC(year, month - 1, 1, 5)); // not reachable: one of the two offsets always fits
}

const MONTH_LABEL = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", month: "long", year: "numeric" });

/** "December 2026" */
export function monthLabelNewYork(now: Date): string {
  return MONTH_LABEL.format(now);
}

/**
 * Tavily's free plan gives 1,000 credits a month (decision D8; confirmed from the account's usage page
 * in Phase 2d). It is only used to show "how much of the free plan is used".
 */
export const TAVILY_FREE_CREDITS = 1000;

/** A search costs what Tavily reported (1 credit for a basic search). Reading pages costs 1 credit per 5 pages read. */
export function tavilyCreditsUsed(searchCredits: number, pagesRead: number): number {
  return Math.round((searchCredits + pagesRead / 5) * 10) / 10;
}

/** 850 → "850", 123,456 → "123K", 1,234,567 → "1.2M". */
export function formatTokens(count: number): string {
  if (count < 1000) return String(Math.round(count));
  if (count < 1_000_000) return `${Math.round(count / 1000)}K`;
  return `${(count / 1_000_000).toFixed(1)}M`;
}

/** $0.84, or "less than $0.01" for a very small amount, or "$0.00". */
export function formatUsd(amount: number): string {
  if (amount <= 0) return "$0.00";
  if (amount < 0.01) return "less than $0.01";
  return `$${amount.toFixed(2)}`;
}

// When a fact's source was written. Pure: no database.
//
// The search service gives a page's date when it knows it. Many news pages have none there, but their
// address carries it: corporate.target.com/news-features/article/2026/09/glamazon-beauty-kim-baker was
// published in September 2026. Asma's decision (Phase 6): use that month when no date was stored.
// Only the month: an address like that rarely has the day, and a made-up day would be shown as fact.
// It is worked out when a page is read, so nothing stored changes and the rule can be removed in code.

// "/2026/09/" (a year from 2000, then a month) as whole parts of the path.
const YEAR_MONTH_PATH = /\/(20\d{2})\/(0[1-9]|1[0-2])(?=\/|$)/;

/** The first day of the month an address names ("/2026/09/" → 1 September 2026, UTC), or null. */
export function monthFromAddress(url: string): Date | null {
  let path: string;
  try {
    path = new URL(url).pathname;
  } catch {
    return null;
  }
  const match = YEAR_MONTH_PATH.exec(path);
  return match ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 1)) : null;
}

/**
 * The fact's source date: the stored one, else the month from its address. `dateFromAddress` tells
 * screens and prompts that only the month is known.
 */
export function withSourceDate<T extends { sourceUrl: string; publishedAt: Date | null }>(row: T): T & { dateFromAddress: boolean } {
  if (row.publishedAt) return { ...row, dateFromAddress: false };
  const month = monthFromAddress(row.sourceUrl);
  return month ? { ...row, publishedAt: month, dateFromAddress: true } : { ...row, dateFromAddress: false };
}

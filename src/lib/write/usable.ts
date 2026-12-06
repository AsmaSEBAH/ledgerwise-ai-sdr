// Which verified facts a first email may use. Pure: no database, no model.
//
// Ledgerwise's rule: an email may use a fact from the company's own main pages (home, about, shop),
// or a fact whose source is dated within the last 24 months. Never a fact from an undated article or
// blog post: Mindful Nutrition's "at Target stores nationwide" came from an undated blog title, and
// nobody can tell whether it is still true. The lead's page still shows such facts, flagged.

/** How far back a dated source may be for an email to use it. */
export const MAX_SOURCE_AGE_MONTHS = 24;

// Parts of a site that are articles, not the brand's main pages.
const ARTICLE_SEGMENTS = new Set(["blog", "blogs", "news", "press", "article", "articles", "journal", "magazine", "post", "posts", "stories", "media"]);

export type EmailUse = { usable: true } | { usable: false; reason: string };

/** "https://www.Brand.com/a" → "brand.com", or null when it is not a web address. */
function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return null;
  }
}

/** A page of the company's own site that is not an article: the home page, about, shop, products... */
export function isOwnMainPage(sourceUrl: string, companyDomain: string): boolean {
  const host = hostOf(sourceUrl);
  if (!host || (host !== companyDomain && !host.endsWith(`.${companyDomain}`))) return false;
  const segments = new URL(sourceUrl).pathname.toLowerCase().split("/").filter(Boolean);
  return !segments.some((segment) => ARTICLE_SEGMENTS.has(segment));
}

/** The earliest source date an email may use, counted from `now`. */
export function oldestUsableDate(now: Date): Date {
  const oldest = new Date(now);
  oldest.setUTCMonth(oldest.getUTCMonth() - MAX_SOURCE_AGE_MONTHS);
  return oldest;
}

/** A source date inside the last 24 months (not in the future). */
export function isRecentlyDated(publishedAt: Date | null, now: Date): boolean {
  if (!publishedAt || Number.isNaN(publishedAt.getTime())) return false;
  return publishedAt >= oldestUsableDate(now) && publishedAt <= now;
}

/** May a first email use this fact? When not, the reason in plain words (shown on the lead's page). */
export function emailUse(fact: { sourceUrl: string; publishedAt: Date | null }, companyDomain: string, now: Date): EmailUse {
  if (isRecentlyDated(fact.publishedAt, now)) return { usable: true };
  if (isOwnMainPage(fact.sourceUrl, companyDomain)) return { usable: true };
  if (fact.publishedAt && fact.publishedAt > now) return { usable: false, reason: "its source date is in the future" };
  if (fact.publishedAt) return { usable: false, reason: `its source is more than ${MAX_SOURCE_AGE_MONTHS} months old` };
  return { usable: false, reason: "it comes from an article or page with no date" };
}

// How leads are shown: labels, colors and small helpers. Pure functions, no database.
import type { CriterionJudgment } from "@/lib/db/schema";
import { CRITERIA, SIZE_LIMITS, TIER_LABELS, WHY_NOW_PHRASES, type CriterionKey } from "@/lib/qualify/rubric";
import { isQualified, type Tier } from "@/lib/qualify/score";
import { formatDay, formatSourceDay } from "@/lib/format";
import { findRelativeTime } from "@/lib/write/dates";

export const TIER_STYLES: Record<Tier, string> = {
  strong: "border-emerald-200 bg-emerald-50 text-emerald-800",
  good: "border-sky-200 bg-sky-50 text-sky-800",
  weak: "border-amber-200 bg-amber-50 text-amber-800",
  not_a_fit: "border-border bg-muted text-muted-foreground",
};

export function tierLabel(tier: Tier): string {
  return TIER_LABELS[tier];
}

export const CATEGORY_LABELS: Record<string, string> = {
  products: "What they sell",
  location: "Location",
  sales_channels: "Where they sell",
  platform: "Store platform",
  size: "Size",
  funding: "Funding",
  hiring: "Hiring",
  expansion: "Expansion",
  contact: "People",
};

/** Display order of the evidence groups on a lead's page. */
export const CATEGORY_ORDER = Object.keys(CATEGORY_LABELS);

export const VERDICT_LABELS: Record<CriterionJudgment["verdict"], string> = {
  yes: "Yes",
  no: "No",
  unknown: "Not confirmed",
};

export function criterionLabel(key: string): string {
  return CRITERIA[key as CriterionKey]?.label ?? key;
}

export function isGate(key: string): boolean {
  return key === "us_based" || key === "sells_online";
}

/** The chips for the "why now" signals that are confirmed (yes, with a source). */
export function whyNowChips(criteria: CriterionJudgment[]): string[] {
  return criteria
    .filter((item) => item.verdict === "yes" && item.evidenceIds.length > 0)
    .map((item) => WHY_NOW_PHRASES[item.criterion as CriterionKey]?.chip)
    .filter((chip): chip is string => Boolean(chip));
}

/** What the warning for an unconfirmed gate says. */
const GATE_WARNINGS: Record<string, string> = {
  us_based: "Check location",
  sells_online: "Check: sells online",
};

export const SIZE_WARNING = "Size not confirmed";

/**
 * Warnings for a lead that is qualified but not fully confirmed, for example "Check location".
 * Shown on the lead, in the leads list and on the email review screen.
 *
 * "Size not confirmed" is only for Strong and Good fits: they get a first email, and an unknown size
 * still earns 10 of 25 points, so a person approving the email must know that nobody confirmed the
 * company is not too big. The score does not change; the warning only makes the gap visible.
 */
export function checkWarnings(criteria: Pick<CriterionJudgment, "criterion" | "verdict">[], tier: Tier): string[] {
  const unknown = criteria.filter((item) => item.verdict === "unknown");
  const warnings = unknown.map((item) => GATE_WARNINGS[item.criterion]).filter((text): text is string => Boolean(text));
  if (isQualified(tier) && unknown.some((item) => item.criterion === "size_fits")) warnings.push(SIZE_WARNING);
  return warnings;
}

/** The sentence on the review screen under a "Size not confirmed" badge: what to check, with the real limits. */
export function sizeWarningText(companyName: string): string {
  const people = SIZE_LIMITS.tooBigEmployees;
  const revenue = SIZE_LIMITS.tooBigRevenueUsd / 1_000_000;
  return (
    `Size not confirmed: the assistant found no employee count or revenue for ${companyName}. ` +
    `Before you approve, check that it is not too big for Ledgerwise (more than ${people} people or $${revenue} million a year means Not a fit) ` +
    `and not too small (fewer than ${SIZE_LIMITS.tooSmallEmployees} people or under $${SIZE_LIMITS.tooSmallRevenueUsd / 1000},000 a year).`
  );
}

/** "https://www.example.com/a/b" → "example.com". */
export function siteName(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

// ---------- When a fact's source was written ----------

/**
 * The date line under every fact. A fact is only as current as its source, so the date is always
 * shown: the date the source gave, or (when the page shows none) when we read it, said plainly.
 */
export function sourceDateLabel(
  item: { publishedAt: Date | null; fetchedAt: Date | null; dateFromAddress?: boolean },
  automatic = false,
): { text: string; dated: boolean } {
  if (automatic && item.fetchedAt) return { text: `checked ${formatDay(item.fetchedAt)}`, dated: true };
  // Only the month is known: never show a day the source did not give.
  if (item.publishedAt && item.dateFromAddress) {
    const month = item.publishedAt.toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
    return { text: `published ${month} (month from the page address)`, dated: true };
  }
  if (item.publishedAt) return { text: `published ${formatSourceDay(item.publishedAt)}`, dated: true };
  if (item.fetchedAt) return { text: `no date on the page · we read it on ${formatDay(item.fetchedAt)}`, dated: false };
  return { text: "source date unknown", dated: false };
}

/**
 * A short warning when the fact or its quote uses words that depend on today's date ("this year").
 * Such words mean the date of the source, not today, so a person must not repeat them.
 */
export function timeWordsNote(item: { fact: string; quote: string }, dated: boolean): string | null {
  const words = findRelativeTime(`${item.fact} ${item.quote}`).filter((word) => !word.endsWith("(no year)"));
  if (words.length === 0) return null;
  const list = words.slice(0, 3).map((word) => `“${word}”`).join(", ");
  return dated
    ? `${list} here means the date of the source, not today. Do not repeat it without the date.`
    : `${list} here could mean any year: the page shows no date. Do not repeat it.`;
}

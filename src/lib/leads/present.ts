// How leads are shown: labels, colors and small helpers. Pure functions, no database.
import type { CriterionJudgment } from "@/lib/db/schema";
import { CRITERIA, TIER_LABELS, WHY_NOW_PHRASES, type CriterionKey } from "@/lib/qualify/rubric";
import type { Tier } from "@/lib/qualify/score";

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

/**
 * Warnings for a lead that is qualified but whose gates are not all confirmed, for example
 * "Check location". Shown on the lead, in the leads list and on the email review screen.
 */
export function checkWarnings(criteria: Pick<CriterionJudgment, "criterion" | "verdict">[]): string[] {
  return criteria
    .filter((item) => item.verdict === "unknown")
    .map((item) => GATE_WARNINGS[item.criterion])
    .filter((text): text is string => Boolean(text));
}

/** "https://www.example.com/a/b" → "example.com". */
export function siteName(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

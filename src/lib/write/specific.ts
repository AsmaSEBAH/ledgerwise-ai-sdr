// Which facts a first email may be built on. Pure functions: no database, no model.
//
// Ledgerwise's rule for outreach: a "why now" signal (hiring for finance or operations, raised
// money, a new sales channel) is NOT required. With one, the email uses it. Without one, the email
// must still be built on another SPECIFIC verified fact about the company, and must not pretend
// that something happened recently.
import type { CriterionJudgment } from "@/lib/db/schema";
import { WHY_NOW_PHRASES } from "@/lib/qualify/rubric";
import { isPlatformOnly } from "./grounding";

/**
 * Facts that are specific to the company and stay true whether or not anything happened lately:
 * what it sells, and where it sells. Location, team size, the store platform and people are not
 * specific enough to be the reason for an email.
 */
export const SPECIFIC_CATEGORIES = ["products", "sales_channels"];

type Criteria = Pick<CriterionJudgment, "criterion" | "verdict" | "evidenceIds">[];

/**
 * The facts behind a CONFIRMED why-now signal: the same signals the "why now" chips show on the
 * Leads page (an answer of "yes" with a source). Only facts that are still verified are returned.
 */
export function whyNowEvidenceIds(verified: { id: number }[], criteria: Criteria): number[] {
  const stillVerified = new Set(verified.map((item) => item.id));
  const ids = criteria
    .filter((item) => item.criterion in WHY_NOW_PHRASES && item.verdict === "yes")
    .flatMap((item) => item.evidenceIds)
    .filter((id) => stillVerified.has(id));
  return [...new Set(ids)];
}

/**
 * The facts an email may cite as its specific fact: a confirmed why-now fact, or a "what / where they
 * sell" fact. A fact that only names the store platform or says the company sells online ("Liquid
 * Youth is powered by Shopify") never counts: it is true of every lead (see grounding.ts).
 */
export function specificEvidenceIds(
  verified: { id: number; category: string; fact: string }[],
  criteria: Criteria,
  company: { name: string; domain: string },
): number[] {
  const whyNow = new Set(whyNowEvidenceIds(verified, criteria));
  return verified
    .filter((item) => whyNow.has(item.id) || SPECIFIC_CATEGORIES.includes(item.category))
    .filter((item) => !isPlatformOnly(item.fact, company))
    .map((item) => item.id);
}

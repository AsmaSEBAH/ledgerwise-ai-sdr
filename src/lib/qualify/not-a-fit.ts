// The plain-English reason a lead is "Not a fit", and the sentences used when its outreach is
// withdrawn. Pure functions: no database, no model.
import type { CriterionJudgment } from "@/lib/db/schema";

/** Why a lead is Not a fit, from its saved criteria: "too big", "not based in the US", ... */
export function notAFitWhy(criteria: Pick<CriterionJudgment, "criterion" | "verdict">[]): string {
  const failed = (key: string) => criteria.some((item) => item.criterion === key && item.verdict === "no");
  const reasons: string[] = [];
  if (failed("size_fits")) reasons.push("too big");
  if (failed("us_based")) reasons.push("not based in the US");
  if (failed("sells_online")) reasons.push("does not sell online");
  return reasons.length > 0 ? reasons.join(" and ") : "the fit score is too low";
}

/** "the size check" for a company that was too big; otherwise a general phrase. */
export function afterWhat(criteria: Pick<CriterionJudgment, "criterion" | "verdict">[], fallback = "a new check"): string {
  return criteria.some((item) => item.criterion === "size_fits" && item.verdict === "no") ? "the size check" : fallback;
}

/** The sentence saved as the reason when a conversation is closed. Same wording for every lead. */
export function closedReason(why: string, after: string): string {
  return `Closed: the company was re-qualified as Not a fit (${why}) after ${after}`;
}

export function cancelledReason(why: string, after: string): string {
  return `Cancelled: the company was re-qualified as Not a fit (${why}) after ${after}`;
}

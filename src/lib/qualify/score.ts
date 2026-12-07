// Turns the model's judgments into a score and a tier. Pure code: no database, no model.
// "The model proposes, code decides": the model says yes/no/unknown with evidence IDs, and
// everything below (which evidence counts, how many points, which tier) is decided here.
import type { CriterionJudgment } from "@/lib/db/schema";
import {
  CRITERIA,
  CRITERIA_ORDER,
  GATES,
  GOOD_FIT_MIN,
  STRONG_FIT_MIN,
  TIER_LABELS,
  WEAK_FIT_MIN,
  WHY_NOW_CAP,
  WHY_NOW_PHRASES,
  type CriterionKey,
  type GateKey,
  type LlmCriterionKey,
  type Verdict,
} from "./rubric";
import type { SizeDecision } from "./size";

export type Tier = keyof typeof TIER_LABELS;

/** What the model returns for one criterion. Not trusted until `computeQualification` has checked it. */
export type LlmJudgment = {
  criterion: LlmCriterionKey;
  verdict: Verdict;
  reason: string;
  evidenceIds: number[];
};

export type ScoreInput = {
  judgments: LlmJudgment[];
  /** IDs of this company's VERIFIED evidence. Anything else the model cites is thrown away. */
  verifiedEvidenceIds: number[];
  /** The best contact whose name and role are backed by a verified quote, if any. */
  contact: { name: string; role: string; evidenceId: number } | null;
  /** The verified evidence row written by the code-run Shopify check, if the check passed. */
  shopifyEvidenceId: number | null;
  /** Company size, decided by code from verified size facts (size.ts). */
  size: Pick<SizeDecision, "verdict" | "reason" | "evidenceIds" | "tooBigBecause"> & { tooSmallBecause?: string | null };
};

export type QualificationResult = {
  score: number;
  tier: Tier;
  needsReview: boolean;
  criteria: CriterionJudgment[];
  summary: string;
};

const NO_ANSWER = "The assistant gave no answer to this question.";
const NO_SOURCE = "No verified source supports an answer, so this counts as unknown.";
const SHOPIFY_REASON = "The online store runs on Shopify (checked automatically).";

function pointsFor(criterion: CriterionKey, verdict: Verdict): number {
  const rule = CRITERIA[criterion];
  if (verdict === "yes") return rule.points;
  if (verdict === "unknown") return rule.unknownPoints ?? 0;
  return 0;
}

/** Judges the model's answers one at a time: keep only verified evidence, and demand a source. */
function checkJudgment(
  judgment: Pick<LlmJudgment, "verdict" | "reason" | "evidenceIds"> | undefined,
  verified: Set<number>,
): Pick<CriterionJudgment, "verdict" | "reason" | "evidenceIds"> {
  if (!judgment) return { verdict: "unknown", reason: NO_ANSWER, evidenceIds: [] };
  const evidenceIds = [...new Set(judgment.evidenceIds)].filter((id) => verified.has(id));
  // A "yes" or "no" with no verified evidence behind it is not an answer we can show or score.
  if (judgment.verdict !== "unknown" && evidenceIds.length === 0) {
    return { verdict: "unknown", reason: NO_SOURCE, evidenceIds: [] };
  }
  return { verdict: judgment.verdict, reason: judgment.reason.trim() || NO_ANSWER, evidenceIds };
}

export type PointsBreakdown = {
  total: number;
  /** Sum of the "why now" criteria before the cap. */
  whyNowRaw: number;
  /** What the "why now" criteria are worth after the cap. */
  whyNowCounted: number;
  capApplied: boolean;
};

/** Adds up the points. The "why now" signals together are worth at most WHY_NOW_CAP. */
export function sumPoints(criteria: Pick<CriterionJudgment, "criterion" | "points">[]): PointsBreakdown {
  let whyNowRaw = 0;
  let other = 0;
  for (const item of criteria) {
    if (CRITERIA[item.criterion as CriterionKey]?.whyNow) whyNowRaw += item.points;
    else other += item.points;
  }
  const whyNowCounted = Math.min(whyNowRaw, WHY_NOW_CAP);
  return { total: other + whyNowCounted, whyNowRaw, whyNowCounted, capApplied: whyNowRaw > WHY_NOW_CAP };
}

export function tierForScore(score: number): Tier {
  if (score >= STRONG_FIT_MIN) return "strong";
  if (score >= GOOD_FIT_MIN) return "good";
  if (score >= WEAK_FIT_MIN) return "weak";
  return "not_a_fit";
}

function summarize(
  tier: Tier,
  score: number,
  criteria: CriterionJudgment[],
  needsReview: boolean,
  tooBigBecause: string | null,
  tooSmallBecause: string | null,
): string {
  const byKey = new Map(criteria.map((item) => [item.criterion, item]));
  const sizeFailed = byKey.get("size_fits")?.verdict === "no";
  const tooBig = sizeFailed && tooBigBecause !== null;
  const tooSmall = sizeFailed && tooSmallBecause !== null;
  if (tier === "not_a_fit" && (tooBig || tooSmall || GATES.some((gate) => byKey.get(gate)?.verdict === "no"))) {
    const reasons: string[] = GATES.filter((gate) => byKey.get(gate)?.verdict === "no").map((gate) =>
      gate === "us_based" ? "does not appear to be based in the US" : "does not appear to sell online",
    );
    if (tooBig) reasons.push(`too big for Ledgerwise, ${tooBigBecause}`);
    if (tooSmall) reasons.push(`too small for Ledgerwise, ${tooSmallBecause}`);
    return `${TIER_LABELS.not_a_fit}: ${reasons.join(" and ")}.`;
  }
  const signals = Object.entries(WHY_NOW_PHRASES)
    .filter(([key]) => byKey.get(key)?.verdict === "yes")
    .map(([, phrase]) => phrase!.summary);
  let text = `${TIER_LABELS[tier]} (${score}/100)`;
  if (signals.length > 0) text += `: ${signals.join(", ")}`;
  text += ".";
  if (needsReview) {
    const unclear = GATES.filter((gate) => byKey.get(gate)?.verdict === "unknown").map((gate) =>
      CRITERIA[gate].label.toLowerCase(),
    );
    text += ` A person should check: ${unclear.join(" and ")}.`;
  }
  return text;
}

export function computeQualification(input: ScoreInput): QualificationResult {
  const verified = new Set(input.verifiedEvidenceIds);
  const answered = new Map<LlmCriterionKey, LlmJudgment>();
  for (const judgment of input.judgments) {
    if (!answered.has(judgment.criterion)) answered.set(judgment.criterion, judgment);
  }

  const criteria: CriterionJudgment[] = CRITERIA_ORDER.map((criterion) => {
    // Whether a decision maker was found is a fact about our own records, so code decides it.
    if (criterion === "contact_found") {
      return input.contact
        ? {
            criterion,
            verdict: "yes",
            reason: `${input.contact.name} is named as ${input.contact.role}.`,
            evidenceIds: [input.contact.evidenceId],
            points: CRITERIA.contact_found.points,
          }
        : { criterion, verdict: "unknown", reason: "No founder, COO or finance lead was found with a source.", evidenceIds: [], points: 0 };
    }
    // Size is decided by code from the numbers in verified size facts; it still has to cite them.
    let checked =
      criterion === "size_fits"
        ? checkJudgment(input.size, verified)
        : checkJudgment(answered.get(criterion), verified);
    // The Shopify check is done by code and beats the model: a Shopify store sells online.
    if (input.shopifyEvidenceId !== null && (criterion === "sells_online" || criterion === "sells_direct_online")) {
      checked = { verdict: "yes", reason: SHOPIFY_REASON, evidenceIds: [input.shopifyEvidenceId] };
    }
    return { criterion, ...checked, points: pointsFor(criterion, checked.verdict) };
  });

  const score = Math.min(sumPoints(criteria).total, 100);
  const verdictOf = (key: GateKey | "size_fits") => criteria.find((item) => item.criterion === key)?.verdict;
  // A company that is clearly too big fails like a gate: it already has a finance team. One that is
  // clearly too small fails the same way: too little to keep books for.
  const failedGate = GATES.some((gate) => verdictOf(gate) === "no") || verdictOf("size_fits") === "no";
  const unknownGate = GATES.some((gate) => verdictOf(gate) === "unknown");

  const tier: Tier = failedGate ? "not_a_fit" : tierForScore(score);
  // A person only needs to look when it could change the outcome: a lead that is not already
  // rejected and whose score is high enough to matter.
  const needsReview = unknownGate && tier !== "not_a_fit";

  return { score, tier, needsReview, criteria, summary: summarize(tier, score, criteria, needsReview, input.size.tooBigBecause, input.size.tooSmallBecause ?? null) };
}

/**
 * "Qualified" means a Strong or Good fit with NO FAILED gate. A failed gate already makes the tier
 * "Not a fit", so the tier alone is enough. A gate that is only UNKNOWN does not block: most small
 * brands never say on their website where they are based. Such a lead is qualified, carries a
 * "Check location" warning, and a person approves every first email anyway (that is the safety net).
 */
export function isQualified(tier: Tier): boolean {
  return tier === "strong" || tier === "good";
}

// The qualification rubric. EVERY weight and threshold lives in this one file, so the sales team
// (and a reviewer) can read how a score is made. The model never outputs a score: it only judges
// each criterion from verified evidence; src/lib/qualify/score.ts adds up the points.

export type Verdict = "yes" | "no" | "unknown";

export const GATES = ["us_based", "sells_online"] as const;

/**
 * Criteria the language model judges. Two are decided by code instead: size_fits (from the
 * numbers in verified size facts, see size.ts) and contact_found (see score.ts).
 */
export const LLM_CRITERIA = [
  "us_based",
  "sells_online",
  "sells_direct_online",
  "amazon_or_wholesale",
  "hiring_finance_ops",
  "recent_funding",
  "new_channel",
] as const;

export type GateKey = (typeof GATES)[number];
export type LlmCriterionKey = (typeof LLM_CRITERIA)[number];
export type CriterionKey = LlmCriterionKey | "size_fits" | "contact_found";

/** The order criteria are listed in, on a lead's page and in the saved qualification. */
export const CRITERIA_ORDER: CriterionKey[] = [
  "us_based",
  "sells_online",
  "sells_direct_online",
  "amazon_or_wholesale",
  "size_fits",
  "hiring_finance_ops",
  "recent_funding",
  "new_channel",
  "contact_found",
];

/**
 * Company size, decided by code from verified size facts (src/lib/qualify/size.ts).
 * Ledgerwise's customers have about 5 to 50 employees or $1M to $10M in yearly revenue.
 * "Too big" uses wide margins (100 people, $20M) because most numbers are third-party estimates,
 * which are rough: only a company CLEARLY outside the range is rejected. The same goes for "too small"
 * (Asma's decision): under about $500K a year, or fewer than 3 people, is Not a fit.
 */
export const SIZE_LIMITS = {
  fitEmployees: { min: 5, max: 50 },
  fitRevenueUsd: { min: 1_000_000, max: 10_000_000 },
  tooBigEmployees: 100, // more than this many people: Not a fit
  tooBigRevenueUsd: 20_000_000, // more than this yearly revenue: Not a fit
  tooSmallEmployees: 3, // fewer than this many people: Not a fit
  tooSmallRevenueUsd: 500_000, // less than this yearly revenue: Not a fit
} as const;

export type CriterionRule = {
  /** Plain-English name shown in the app. */
  label: string;
  /** The question the model answers (yes / no / unknown), using verified evidence only. */
  question: string;
  /** Points for "yes". A gate has no points: it can only pass, fail or need a check. */
  points: number;
  /** Points for "unknown", when different from 0. */
  unknownPoints?: number;
  /** Counts toward the "why now" cap. */
  whyNow?: boolean;
};

export const CRITERIA: Record<CriterionKey, CriterionRule> = {
  us_based: {
    label: "Based in the US",
    question: "Is the company based in the United States (headquarters or main operations)?",
    points: 0,
  },
  sells_online: {
    label: "Sells online",
    question: "Does the company sell products online (its own website, a Shopify store, Amazon or similar)?",
    points: 0,
  },
  sells_direct_online: {
    label: "Sells directly to customers online",
    question: "Does the company sell directly to customers on its own website or online store?",
    points: 15,
  },
  amazon_or_wholesale: {
    label: "Also sells on Amazon or wholesale",
    question: "Does the company also sell through Amazon, another marketplace, or wholesale or retail partners?",
    points: 5,
  },
  size_fits: {
    label: "Right size",
    // Not asked to the model: code compares the numbers of verified size facts with SIZE_LIMITS.
    question:
      "About 5 to 50 employees or $1 million to $10 million in yearly revenue. Clearly bigger (more than about 100 people, " +
      "more than about $20 million, publicly traded, or owned by a large group) or clearly smaller (fewer than 3 people " +
      "or under about $500 thousand) means Not a fit.",
    points: 25,
    unknownPoints: 10, // size is often not public: do not punish a lead for that, but do not reward it fully
  },
  hiring_finance_ops: {
    label: "Hiring for finance or operations",
    question: "Is the company hiring for a finance, accounting, bookkeeping or operations role?",
    points: 20,
    whyNow: true,
  },
  recent_funding: {
    label: "Raised money recently",
    question:
      "Did the company raise money (for example a seed round or Series A) in the last 24 months? " +
      "Compare the date in the evidence with today's date.",
    points: 15,
    whyNow: true,
  },
  new_channel: {
    label: "Expanding into a new channel",
    question:
      "Is the company launching, or did it recently launch (about the last 12 months), a new way to sell: " +
      "retail stores, wholesale, Amazon or new countries?",
    points: 15,
    whyNow: true,
  },
  contact_found: {
    label: "Decision maker found",
    question: "A founder, COO or finance lead is named, with a source.",
    points: 15,
  },
};

/** "Why now" signals are worth at most this many points together (20 + 15 + 15 would be 50). */
export const WHY_NOW_CAP = 40;

/** Tier thresholds: the lowest score that reaches each tier. Below WEAK_FIT_MIN is "Not a fit". */
export const STRONG_FIT_MIN = 70;
export const GOOD_FIT_MIN = 50;
export const WEAK_FIT_MIN = 30;

/** Highest possible score: direct 15 + marketplace 5 + size 25 + why-now cap 40 + contact 15. */
export const MAX_SCORE = 100;

export const TIER_LABELS = {
  strong: "Strong fit",
  good: "Good fit",
  weak: "Weak fit",
  not_a_fit: "Not a fit",
} as const;

/** Short phrases for the "why now" signals, used in the summary sentence and as chips in the app. */
export const WHY_NOW_PHRASES: Partial<Record<CriterionKey, { chip: string; summary: string }>> = {
  hiring_finance_ops: { chip: "Hiring", summary: "hiring for finance or operations" },
  recent_funding: { chip: "Raised money", summary: "raised money recently" },
  new_channel: { chip: "New channel", summary: "expanding into a new channel" },
};

/**
 * Words that make a person a contact worth reaching: the founder, the COO, or whoever runs finance.
 * A person's role must contain one of these. CEO is included because at brands this small the
 * CEO is usually the founder.
 */
export const CONTACT_ROLE_WORDS = [
  "founder",
  "co-founder",
  "cofounder",
  "owner",
  "ceo",
  "chief executive",
  "coo",
  "chief operating",
  "operations",
  "cfo",
  "chief financial",
  "finance",
  "controller",
  "accounting",
];

// Company size is decided by code, not by the model. The size check (research/pipeline.ts) saves
// verified size facts whose number code found in the quote; this file compares those numbers with
// SIZE_LIMITS. Pure functions: no database, no model.
import type { SizeDetail } from "@/lib/db/schema";
import { normalizeDomain } from "@/lib/research/domain";
import { SIZE_LIMITS, type Verdict } from "./rubric";

export type SizeFact = SizeDetail & { evidenceId: number; sourceUrl: string };

export type SizeDecision = {
  verdict: Verdict;
  /** One plain-English sentence for the lead's page. */
  reason: string;
  evidenceIds: number[];
  /** For the summary of a company that is too big, e.g. "about 1,000 employees (estimate from zippia.com)". */
  tooBigBecause: string | null;
  /** The same for a company that is too small, e.g. "about 2 employees (estimate from linkedin.com)". */
  tooSmallBecause: string | null;
};

/** How the size reason starts. notAFitWhy() reads it to tell "too big" from "too small". */
export const TOO_BIG_REASON = "Too big for Ledgerwise";
export const TOO_SMALL_REASON = "Too small for Ledgerwise";

function formatUsd(value: number): string {
  if (value >= 1e9) return `$${Number((value / 1e9).toFixed(1))} billion`;
  if (value >= 1e6) return `$${Number((value / 1e6).toFixed(1))} million`;
  return `$${Math.round(value).toLocaleString("en-US")}`;
}

/** Short form for ranges, as data sites write it: "$10M", "$1.5B", "$500K". */
function formatUsdShort(value: number): string {
  if (value >= 1e9) return `$${Number((value / 1e9).toFixed(1))}B`;
  if (value >= 1e6) return `$${Number((value / 1e6).toFixed(1))}M`;
  if (value >= 1e3) return `$${Number((value / 1e3).toFixed(1))}K`;
  return `$${Math.round(value)}`;
}

const count = (value: number) => Math.round(value).toLocaleString("en-US");

/**
 * "about 1,000 employees", "about $300 million in yearly revenue", "a publicly traded company".
 * A range or an open range is shown as the source wrote it: "51-200 employees", "$10M+ revenue".
 */
export function describeSize(detail: Pick<SizeDetail, "kind" | "value" | "high" | "orMore">): string {
  const low = detail.value ?? 0;
  const high = detail.high ?? null;
  switch (detail.kind) {
    case "employees":
      if (high !== null) return `${count(low)}-${count(high)} employees`;
      if (detail.orMore) return `${count(low)}+ employees`;
      return `about ${count(low)} employees`;
    case "revenue":
      if (high !== null) return `${formatUsdShort(low)}-${formatUsdShort(high)} revenue`;
      if (detail.orMore) return `${formatUsdShort(low)}+ revenue`;
      return `about ${formatUsd(low)} in yearly revenue`;
    case "public_company":
      return "a publicly traded company";
    case "owned_by_large_group":
      return "owned by a large group";
  }
}

/** Where the number comes from. Numbers from other people's pages are labeled as estimates. */
export function sizeSource(fact: Pick<SizeFact, "estimate" | "sourceUrl">): string {
  const site = normalizeDomain(fact.sourceUrl) ?? "another website";
  return fact.estimate ? `estimate from ${site}` : `from ${site}`;
}

function described(fact: SizeFact): string {
  return `${describeSize(fact)} (${sizeSource(fact)})`;
}

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function isTooBig(fact: Pick<SizeDetail, "kind" | "value">): boolean {
  if (fact.kind === "public_company" || fact.kind === "owned_by_large_group") return true;
  if (fact.value === null) return false;
  return fact.kind === "employees" ? fact.value > SIZE_LIMITS.tooBigEmployees : fact.value > SIZE_LIMITS.tooBigRevenueUsd;
}

/**
 * Clearly too small: fewer than 3 people, or under $500K a year. A range counts by its upper end
 * ("1-10 employees" is not too small, "$100K-$400K" is), and "$500K+" never is.
 */
export function isTooSmall(fact: Pick<SizeDetail, "kind" | "value" | "high" | "orMore">): boolean {
  if (fact.kind !== "employees" && fact.kind !== "revenue") return false;
  if (fact.value === null || fact.orMore) return false;
  const top = fact.high ?? fact.value;
  return fact.kind === "employees" ? top < SIZE_LIMITS.tooSmallEmployees : top < SIZE_LIMITS.tooSmallRevenueUsd;
}

function fitsRange(fact: Pick<SizeDetail, "kind" | "value">): boolean {
  if (fact.value === null) return false;
  const range = fact.kind === "employees" ? SIZE_LIMITS.fitEmployees : fact.kind === "revenue" ? SIZE_LIMITS.fitRevenueUsd : null;
  return range !== null && fact.value >= range.min && fact.value <= range.max;
}

/**
 * - Any verified fact that shows the company is clearly too big wins: "no" (a failed gate: Not a fit).
 * - Then any verified fact that shows it is clearly too small (under 3 people or $500K): also "no".
 *   Like "too big", it wins over a fact that fits: data sites disagree, and Asma's rule is to reject
 *   a company that a verified estimate puts clearly outside the range.
 * - Otherwise a fact inside 5-50 people or $1M-$10M: "yes".
 * - Otherwise (no size facts, or numbers between the range and the limits): "unknown".
 */
export function decideSize(facts: SizeFact[]): SizeDecision {
  const tooBig = facts.filter(isTooBig);
  if (tooBig.length > 0) {
    return {
      verdict: "no",
      reason: `${TOO_BIG_REASON}: ${tooBig.slice(0, 2).map(described).join("; ")}.`,
      evidenceIds: tooBig.map((fact) => fact.evidenceId),
      tooBigBecause: described(tooBig[0]),
      tooSmallBecause: null,
    };
  }

  const tooSmall = facts.filter(isTooSmall);
  if (tooSmall.length > 0) {
    return {
      verdict: "no",
      reason: `${TOO_SMALL_REASON}: ${tooSmall.slice(0, 2).map(described).join("; ")}.`,
      evidenceIds: tooSmall.map((fact) => fact.evidenceId),
      tooBigBecause: null,
      tooSmallBecause: described(tooSmall[0]),
    };
  }

  const fits = facts.filter(fitsRange);
  if (fits.length > 0) {
    return {
      verdict: "yes",
      reason: `${capitalize(described(fits[0]))}: inside Ledgerwise's usual range (5 to 50 people, or $1 to $10 million a year).`,
      evidenceIds: fits.map((fact) => fact.evidenceId),
      tooBigBecause: null,
      tooSmallBecause: null,
    };
  }

  if (facts.length > 0) {
    return {
      verdict: "unknown",
      reason: `${capitalize(described(facts[0]))}: not clearly inside or outside Ledgerwise's usual range, so it counts as not confirmed.`,
      evidenceIds: facts.map((fact) => fact.evidenceId),
      tooBigBecause: null,
      tooSmallBecause: null,
    };
  }

  return {
    verdict: "unknown",
    reason: "No employee count or revenue was found, so the size counts as not confirmed.",
    evidenceIds: [],
    tooBigBecause: null,
    tooSmallBecause: null,
  };
}

import { describe, expect, it } from "vitest";
import { specificEvidenceIds, whyNowEvidenceIds } from "./specific";

const facts = [
  { id: 1, category: "products" },
  { id: 2, category: "location" },
  { id: 3, category: "hiring" },
  { id: 4, category: "sales_channels" },
  { id: 5, category: "funding" },
  { id: 6, category: "size" },
  { id: 7, category: "contact" },
  { id: 8, category: "platform" },
];

const answer = (criterion: string, verdict: "yes" | "no" | "unknown", evidenceIds: number[]) => ({ criterion, verdict, evidenceIds });

describe("whyNowEvidenceIds", () => {
  it("returns the facts behind a confirmed why-now signal", () => {
    const criteria = [answer("hiring_finance_ops", "yes", [3]), answer("recent_funding", "yes", [5])];
    expect(whyNowEvidenceIds(facts, criteria)).toEqual([3, 5]);
  });

  it("ignores signals that are not confirmed (a hiring fact for another kind of job is not a reason to write)", () => {
    const criteria = [answer("hiring_finance_ops", "unknown", [3]), answer("recent_funding", "no", [5])];
    expect(whyNowEvidenceIds(facts, criteria)).toEqual([]);
  });

  it("ignores answers that are not why-now signals", () => {
    expect(whyNowEvidenceIds(facts, [answer("us_based", "yes", [2]), answer("sells_online", "yes", [8])])).toEqual([]);
  });

  it("drops a fact that is no longer verified, and lists each fact once", () => {
    const criteria = [answer("hiring_finance_ops", "yes", [3, 99]), answer("new_channel", "yes", [3])];
    expect(whyNowEvidenceIds(facts, criteria)).toEqual([3]);
  });
});

describe("specificEvidenceIds", () => {
  it("counts what the company sells and where it sells, with no why-now signal at all", () => {
    expect(specificEvidenceIds(facts, [])).toEqual([1, 4]);
  });

  it("does not count location, size, platform, people, or an unconfirmed hiring or funding fact", () => {
    const ids = specificEvidenceIds(facts, [answer("hiring_finance_ops", "unknown", [3])]);
    for (const generic of [2, 3, 5, 6, 7, 8]) expect(ids).not.toContain(generic);
  });

  it("adds the facts of a confirmed why-now signal", () => {
    expect(specificEvidenceIds(facts, [answer("recent_funding", "yes", [5])])).toEqual([1, 4, 5]);
  });

  it("is empty when the company has only generic facts", () => {
    expect(specificEvidenceIds([{ id: 2, category: "location" }, { id: 6, category: "size" }], [])).toEqual([]);
  });
});

import { describe, expect, it } from "vitest";
import { refreshSizeFact } from "./size-refresh";

const saved = (quote: string, overrides = {}) => ({
  fact: "About 51 employees (estimate from growjo.com).",
  quote,
  sourceUrl: "https://growjo.com/company/Brand",
  sizeDetail: { kind: "employees" as const, value: 51, estimate: true },
  ...overrides,
});

describe("refreshSizeFact", () => {
  it("rewrites a one-number fact as the range the quote says", () => {
    expect(refreshSizeFact(saved("Company size: 51-200 employees"))).toEqual({
      fact: "51-200 employees (estimate from growjo.com).",
      sizeDetail: { kind: "employees", value: 51, estimate: true, high: 200, orMore: false },
    });
  });

  it("rewrites revenue 'or more' as written", () => {
    const row = saved("iRESTORE has $10M+ in annual revenue", {
      fact: "About $10 million in yearly revenue (estimate from leadiq.com).",
      sourceUrl: "https://leadiq.com/c/irestore",
      sizeDetail: { kind: "revenue" as const, value: 10_000_000, estimate: true },
    });
    expect(refreshSizeFact(row)).toEqual({
      fact: "$10M+ revenue (estimate from leadiq.com).",
      sizeDetail: { kind: "revenue", value: 10_000_000, estimate: true, high: null, orMore: true },
    });
  });

  it("changes nothing when the quote gives one plain number", () => {
    const row = saved("Latico has 51 employees.", { fact: "About 51 employees (estimate from growjo.com)." });
    expect(refreshSizeFact(row)).toBeNull();
  });

  it("never changes the number the size decision uses", () => {
    const result = refreshSizeFact(saved("Company size: 51-200 employees"));
    expect(result?.sizeDetail.value).toBe(51);
  });

  it("leaves a fact alone when its number is no longer found in the quote", () => {
    expect(refreshSizeFact(saved("Company size: 11-50 employees"))).toBeNull();
  });

  it("leaves public and owned-company facts alone", () => {
    const row = saved("The brand was acquired by Unilever.", { sizeDetail: { kind: "owned_by_large_group" as const, value: null, estimate: false } });
    expect(refreshSizeFact(row)).toBeNull();
  });

  it("is stable: running it on its own result changes nothing", () => {
    const first = refreshSizeFact(saved("Company size: 51-200 employees"))!;
    const again = refreshSizeFact(saved("Company size: 51-200 employees", { fact: first.fact, sizeDetail: first.sizeDetail }));
    expect(again).toBeNull();
  });
});

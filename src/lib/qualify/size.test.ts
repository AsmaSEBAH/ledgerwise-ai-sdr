import { describe, expect, it } from "vitest";
import { decideSize, describeSize, isTooSmall, sizeSource, type SizeFact } from "./size";

const fact = (overrides: Partial<SizeFact>): SizeFact => ({
  evidenceId: 1,
  kind: "employees",
  value: 20,
  estimate: true,
  sourceUrl: "https://www.zippia.com/brand-careers/",
  ...overrides,
});

describe("describeSize and sizeSource", () => {
  it("writes numbers the way a salesperson reads them", () => {
    expect(describeSize({ kind: "employees", value: 1000 })).toBe("about 1,000 employees");
    expect(describeSize({ kind: "revenue", value: 300_000_000 })).toBe("about $300 million in yearly revenue");
    expect(describeSize({ kind: "revenue", value: 1_200_000_000 })).toBe("about $1.2 billion in yearly revenue");
    expect(describeSize({ kind: "revenue", value: 750_000 })).toBe("about $750,000 in yearly revenue");
    expect(describeSize({ kind: "public_company", value: null })).toBe("a publicly traded company");
  });

  it("shows a range as the source writes it (the decision still uses the lower end)", () => {
    expect(describeSize({ kind: "employees", value: 51, high: 200 })).toBe("51-200 employees");
    expect(describeSize({ kind: "employees", value: 1000, orMore: true })).toBe("1,000+ employees");
    expect(describeSize({ kind: "revenue", value: 10_000_000, orMore: true })).toBe("$10M+ revenue");
    expect(describeSize({ kind: "revenue", value: 1_000_000, high: 5_000_000 })).toBe("$1M-$5M revenue");
    expect(describeSize({ kind: "revenue", value: 1_500_000, high: 25_000_000 })).toBe("$1.5M-$25M revenue");
    expect(describeSize({ kind: "revenue", value: 500_000, high: 900_000 })).toBe("$500K-$900K revenue");
    // A fact saved before ranges existed has no high / orMore and reads as before.
    expect(describeSize({ kind: "employees", value: 51 })).toBe("about 51 employees");
  });

  it("labels numbers from other people's pages as estimates, with the site", () => {
    expect(sizeSource({ estimate: true, sourceUrl: "https://www.zippia.com/x/" })).toBe("estimate from zippia.com");
    expect(sizeSource({ estimate: false, sourceUrl: "https://brand.com/about" })).toBe("from brand.com");
  });
});

describe("decideSize", () => {
  it("no size facts: unknown", () => {
    expect(decideSize([])).toMatchObject({ verdict: "unknown", evidenceIds: [], tooBigBecause: null });
  });

  it("inside 5-50 people or $1M-$10M: yes", () => {
    expect(decideSize([fact({ value: 20 })])).toMatchObject({ verdict: "yes", evidenceIds: [1] });
    expect(decideSize([fact({ kind: "revenue", value: 4_000_000 })]).verdict).toBe("yes");
  });

  it("clearly too big: no, with the reason and the source", () => {
    const decision = decideSize([fact({ evidenceId: 7, value: 1000 })]);
    expect(decision).toMatchObject({ verdict: "no", evidenceIds: [7], tooBigBecause: "about 1,000 employees (estimate from zippia.com)" });
    expect(decision.reason).toBe("Too big for Ledgerwise: about 1,000 employees (estimate from zippia.com).");
  });

  it("uses the wide limits: 100 people and $20M are not yet 'too big'", () => {
    expect(decideSize([fact({ value: 100 })]).verdict).toBe("unknown");
    expect(decideSize([fact({ value: 101 })]).verdict).toBe("no");
    expect(decideSize([fact({ kind: "revenue", value: 20_000_000 })]).verdict).toBe("unknown");
    expect(decideSize([fact({ kind: "revenue", value: 20_000_001 })]).verdict).toBe("no");
  });

  it("between the usual range and the limits: unknown, but the fact is still shown", () => {
    const decision = decideSize([fact({ evidenceId: 3, value: 80 })]);
    expect(decision).toMatchObject({ verdict: "unknown", evidenceIds: [3] });
    expect(decision.reason).toContain("About 80 employees (estimate from zippia.com)");
    // Fewer than 3 people used to stay unknown here; it is Not a fit now (see "too small" below).
    expect(decideSize([fact({ value: 4 })]).verdict).toBe("unknown");
  });

  it("a public company or one owned by a large group is too big", () => {
    expect(decideSize([fact({ kind: "public_company", value: null })]).verdict).toBe("no");
    expect(decideSize([fact({ kind: "owned_by_large_group", value: null })]).verdict).toBe("no");
  });

  it("decides with the LOWER end of a range, and says the range in the reason", () => {
    // 51-200 employees: the lower end (51) is above 50 but not above 100, so it is neither a fit nor too big.
    const straddling = decideSize([fact({ value: 51, high: 200 })]);
    expect(straddling.verdict).toBe("unknown");
    expect(straddling.reason).toContain("51-200 employees (estimate from zippia.com)");
    // 11-50 employees fits; 101-250 is too big.
    expect(decideSize([fact({ value: 11, high: 50 })]).verdict).toBe("yes");
    const tooBig = decideSize([fact({ value: 101, high: 250 })]);
    expect(tooBig).toMatchObject({ verdict: "no", tooBigBecause: "101-250 employees (estimate from zippia.com)" });
    // "$10M+" keeps using $10M.
    expect(decideSize([fact({ kind: "revenue", value: 10_000_000, orMore: true })]).verdict).toBe("yes");
  });

  it("when facts disagree, any 'too big' fact wins", () => {
    const decision = decideSize([fact({ evidenceId: 1, value: 30 }), fact({ evidenceId: 2, kind: "revenue", value: 60_000_000, estimate: false, sourceUrl: "https://brand.com/" })]);
    expect(decision).toMatchObject({ verdict: "no", evidenceIds: [2], tooBigBecause: "about $60 million in yearly revenue (from brand.com)" });
  });
});

describe("too small (Asma: fewer than 3 people or under about $500K a year is Not a fit)", () => {
  it("fewer than 3 people is too small; 3 is not", () => {
    expect(isTooSmall({ kind: "employees", value: 2 })).toBe(true);
    expect(isTooSmall({ kind: "employees", value: 1 })).toBe(true);
    expect(isTooSmall({ kind: "employees", value: 3 })).toBe(false);
  });

  it("under $500K a year is too small; $500K is not", () => {
    expect(isTooSmall({ kind: "revenue", value: 342_220 })).toBe(true); // the real Liquid Youth estimate
    expect(isTooSmall({ kind: "revenue", value: 499_999 })).toBe(true);
    expect(isTooSmall({ kind: "revenue", value: 500_000 })).toBe(false);
  });

  it("a range counts by its upper end, and 'or more' is never too small", () => {
    expect(isTooSmall({ kind: "employees", value: 1, high: 10 })).toBe(false); // "1-10 employees"
    expect(isTooSmall({ kind: "employees", value: 1, high: 2 })).toBe(true);
    expect(isTooSmall({ kind: "revenue", value: 100_000, high: 400_000 })).toBe(true);
    expect(isTooSmall({ kind: "revenue", value: 100_000, high: 900_000 })).toBe(false);
    expect(isTooSmall({ kind: "revenue", value: 300_000, orMore: true })).toBe(false);
  });

  it("is never true for facts without a number, or about public companies and large groups", () => {
    expect(isTooSmall({ kind: "employees", value: null })).toBe(false);
    expect(isTooSmall({ kind: "public_company", value: null })).toBe(false);
    expect(isTooSmall({ kind: "owned_by_large_group", value: null })).toBe(false);
  });

  it("decides 'no' with the reason and the source", () => {
    const decision = decideSize([fact({ evidenceId: 7, kind: "revenue", value: 342_220, sourceUrl: "https://prospeo.io/c/liquid-youth-nutrition-revenue" })]);
    expect(decision).toMatchObject({
      verdict: "no",
      reason: "Too small for Ledgerwise: about $342,220 in yearly revenue (estimate from prospeo.io).",
      evidenceIds: [7],
      tooBigBecause: null,
      tooSmallBecause: "about $342,220 in yearly revenue (estimate from prospeo.io)",
    });
  });

  it("a fact that fits does not save a company that another verified fact puts clearly too small", () => {
    const decision = decideSize([fact({ evidenceId: 1, value: 7 }), fact({ evidenceId: 2, kind: "revenue", value: 342_220 })]);
    expect(decision).toMatchObject({ verdict: "no", evidenceIds: [2] });
  });

  it("too big still wins when facts say both", () => {
    const decision = decideSize([fact({ evidenceId: 1, value: 2 }), fact({ evidenceId: 2, kind: "revenue", value: 60_000_000 })]);
    expect(decision.reason.startsWith("Too big for Ledgerwise")).toBe(true);
  });

  it("3 people, 4 people and 'about $500K' stay unknown or fit as before", () => {
    expect(decideSize([fact({ value: 4 })]).verdict).toBe("unknown");
    expect(decideSize([fact({ value: 3 })]).verdict).toBe("unknown");
    expect(decideSize([fact({ kind: "revenue", value: 500_000 })]).verdict).toBe("unknown");
    expect(decideSize([fact({ kind: "employees", value: 1, high: 10 })]).verdict).toBe("unknown");
  });
});

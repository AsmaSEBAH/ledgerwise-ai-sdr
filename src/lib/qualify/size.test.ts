import { describe, expect, it } from "vitest";
import { decideSize, describeSize, sizeSource, type SizeFact } from "./size";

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

  it("between the usual range and the limits, or very small: unknown, but the fact is still shown", () => {
    const decision = decideSize([fact({ evidenceId: 3, value: 80 })]);
    expect(decision).toMatchObject({ verdict: "unknown", evidenceIds: [3] });
    expect(decision.reason).toContain("About 80 employees (estimate from zippia.com)");
    expect(decideSize([fact({ value: 2 })]).verdict).toBe("unknown");
  });

  it("a public company or one owned by a large group is too big", () => {
    expect(decideSize([fact({ kind: "public_company", value: null })]).verdict).toBe("no");
    expect(decideSize([fact({ kind: "owned_by_large_group", value: null })]).verdict).toBe("no");
  });

  it("when facts disagree, any 'too big' fact wins", () => {
    const decision = decideSize([fact({ evidenceId: 1, value: 30 }), fact({ evidenceId: 2, kind: "revenue", value: 60_000_000, estimate: false, sourceUrl: "https://brand.com/" })]);
    expect(decision).toMatchObject({ verdict: "no", evidenceIds: [2], tooBigBecause: "about $60 million in yearly revenue (from brand.com)" });
  });
});

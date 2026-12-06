import { describe, expect, it } from "vitest";
import type { CriterionJudgment } from "@/lib/db/schema";
import { checkWarnings, siteName, whyNowChips } from "./present";

const judgment = (criterion: string, verdict: CriterionJudgment["verdict"], evidenceIds: number[] = [1]): CriterionJudgment => ({
  criterion,
  verdict,
  reason: "",
  evidenceIds,
  points: 0,
});

describe("whyNowChips", () => {
  it("shows a chip for each confirmed why-now signal", () => {
    const criteria = [
      judgment("hiring_finance_ops", "yes"),
      judgment("recent_funding", "yes"),
      judgment("new_channel", "unknown", []),
      judgment("size_fits", "yes"),
    ];
    expect(whyNowChips(criteria)).toEqual(["Hiring", "Raised money"]);
  });

  it("never shows a chip without a source", () => {
    expect(whyNowChips([judgment("recent_funding", "yes", [])])).toEqual([]);
  });
});

describe("checkWarnings", () => {
  it('says "Check location" when the US gate is unknown', () => {
    expect(checkWarnings([judgment("us_based", "unknown", []), judgment("sells_online", "yes")])).toEqual(["Check location"]);
  });

  it("names the gate when the online-store gate is unknown, and lists both when both are", () => {
    expect(checkWarnings([judgment("us_based", "yes"), judgment("sells_online", "unknown", [])])).toEqual(["Check: sells online"]);
    expect(checkWarnings([judgment("us_based", "unknown", []), judgment("sells_online", "unknown", [])])).toEqual([
      "Check location",
      "Check: sells online",
    ]);
  });

  it("has no warning when the gates are confirmed, and ignores other unknown criteria", () => {
    expect(checkWarnings([judgment("us_based", "yes"), judgment("sells_online", "yes"), judgment("size_fits", "unknown", [])])).toEqual([]);
  });
});

describe("siteName", () => {
  it("shows the site's name without www", () => {
    expect(siteName("https://www.techcrunch.com/2026/01/01/x")).toBe("techcrunch.com");
  });
  it("returns the text as is when it is not a URL", () => {
    expect(siteName("not a url")).toBe("not a url");
  });
});

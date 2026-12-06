import { describe, expect, it } from "vitest";
import type { CriterionJudgment } from "@/lib/db/schema";
import { siteName, whyNowChips } from "./present";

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

describe("siteName", () => {
  it("shows the site's name without www", () => {
    expect(siteName("https://www.techcrunch.com/2026/01/01/x")).toBe("techcrunch.com");
  });
  it("returns the text as is when it is not a URL", () => {
    expect(siteName("not a url")).toBe("not a url");
  });
});

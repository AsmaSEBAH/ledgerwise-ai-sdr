import { describe, expect, it } from "vitest";
import type { CriterionJudgment } from "@/lib/db/schema";
import { checkWarnings, SIZE_WARNING, siteName, sizeWarningText, sourceDateLabel, timeWordsNote, whyNowChips } from "./present";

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
    expect(checkWarnings([judgment("us_based", "unknown", []), judgment("sells_online", "yes")], "good")).toEqual(["Check location"]);
  });

  it("names the gate when the online-store gate is unknown, and lists both when both are", () => {
    expect(checkWarnings([judgment("us_based", "yes"), judgment("sells_online", "unknown", [])], "good")).toEqual(["Check: sells online"]);
    expect(checkWarnings([judgment("us_based", "unknown", []), judgment("sells_online", "unknown", [])], "good")).toEqual([
      "Check location",
      "Check: sells online",
    ]);
  });

  it('says "Size not confirmed" on a Strong or Good fit whose size is unknown (they get a first email)', () => {
    const criteria = [judgment("us_based", "yes"), judgment("sells_online", "yes"), judgment("size_fits", "unknown", [])];
    expect(checkWarnings(criteria, "strong")).toEqual([SIZE_WARNING]);
    expect(checkWarnings(criteria, "good")).toEqual([SIZE_WARNING]);
    expect(checkWarnings([judgment("us_based", "unknown", []), judgment("size_fits", "unknown", [])], "good")).toEqual(["Check location", SIZE_WARNING]);
  });

  it("has no size warning on a Weak fit or a Not a fit (no email is written), nor when the size is confirmed", () => {
    const unknownSize = [judgment("us_based", "yes"), judgment("sells_online", "yes"), judgment("size_fits", "unknown", [])];
    expect(checkWarnings(unknownSize, "weak")).toEqual([]);
    expect(checkWarnings(unknownSize, "not_a_fit")).toEqual([]);
    expect(checkWarnings([judgment("us_based", "yes"), judgment("sells_online", "yes"), judgment("size_fits", "yes")], "strong")).toEqual([]);
  });

  it("ignores other unknown criteria", () => {
    expect(checkWarnings([judgment("us_based", "yes"), judgment("recent_funding", "unknown", [])], "strong")).toEqual([]);
  });
});

describe("sizeWarningText", () => {
  it("names the company and says what to check, with the real limits", () => {
    expect(sizeWarningText("Kosterina")).toBe(
      "Size not confirmed: the assistant found no employee count or revenue for Kosterina. " +
        "Before you approve, check that it is not too big for Ledgerwise (more than 100 people or $20 million a year means Not a fit) " +
        "and not too small (fewer than 3 people or under $500,000 a year).",
    );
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

describe("sourceDateLabel: every fact shows how old its source is", () => {
  it("shows the date the source gave", () => {
    expect(sourceDateLabel({ publishedAt: new Date("2025-03-12T00:00:00Z"), fetchedAt: new Date("2026-12-06T10:00:00Z") })).toEqual({
      text: "published Mar 12, 2025",
      dated: true,
    });
  });

  it("does not move a date to the day before because of the New York time zone", () => {
    expect(sourceDateLabel({ publishedAt: new Date("2025-03-01T00:00:00Z"), fetchedAt: null }).text).toBe("published Mar 1, 2025");
  });

  it("says so, and when we read the page, when the page shows no date", () => {
    expect(sourceDateLabel({ publishedAt: null, fetchedAt: new Date("2026-12-06T15:00:00Z") })).toEqual({
      text: "no date on the page · we read it on Dec 6, 2026",
      dated: false,
    });
  });

  it("shows only the month when the date came from the page's address, and says so", () => {
    expect(sourceDateLabel({ publishedAt: new Date("2026-09-01T00:00:00Z"), fetchedAt: new Date("2026-12-06T15:00:00Z"), dateFromAddress: true })).toEqual({
      text: "published September 2026 (month from the page address)",
      dated: true,
    });
  });

  it("still says something when we know nothing", () => {
    expect(sourceDateLabel({ publishedAt: null, fetchedAt: null })).toEqual({ text: "source date unknown", dated: false });
  });

  it("says when the automatic store check was made", () => {
    expect(sourceDateLabel({ publishedAt: null, fetchedAt: new Date("2026-12-06T15:00:00Z") }, true)).toEqual({ text: "checked Dec 6, 2026", dated: true });
  });
});

describe("timeWordsNote", () => {
  const fact = { fact: "Little Spoon plans to sell 50 products in Target.", quote: "plans to sell 50 products in Target stores by the end of this year" };

  it("warns that a time word means the date of the source", () => {
    expect(timeWordsNote(fact, true)).toContain("“this year”");
    expect(timeWordsNote(fact, true)).toContain("not today");
  });

  it("warns that the year could be any year when the page has no date", () => {
    expect(timeWordsNote(fact, false)).toContain("no date");
  });

  it("says nothing about a fact without time words", () => {
    expect(timeWordsNote({ fact: "They sell candles.", quote: "Hand-poured candles since 2019." }, true)).toBeNull();
  });
});

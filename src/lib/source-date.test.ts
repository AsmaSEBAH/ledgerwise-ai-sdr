import { describe, expect, it } from "vitest";
import { monthFromAddress, withSourceDate } from "./source-date";

describe("monthFromAddress", () => {
  // The real pages behind Glamazon Beauty's and Peta Jane Beauty's Target facts.
  it("reads the year and month from a news address", () => {
    expect(monthFromAddress("https://corporate.target.com/news-features/article/2026/09/glamazon-beauty-kim-baker")?.toISOString()).toBe("2026-09-01T00:00:00.000Z");
    expect(monthFromAddress("https://techcrunch.com/2025/03/12/hearth-candles-seed/")?.toISOString()).toBe("2025-03-01T00:00:00.000Z");
    expect(monthFromAddress("https://example.com/news/2024/11")?.toISOString()).toBe("2024-11-01T00:00:00.000Z");
  });

  it("finds nothing in addresses without a year and month", () => {
    for (const url of [
      "https://www.mymindfulnutrition.com/blogs/mindful-living/mindful-nutrition-now-available-at-target-stores-nationwide",
      "https://chaindrugreview.com/liquid-youth-collagen-beverage-now-available-at-target-and-walmart",
      "https://example.com/products/2026", // a year alone
      "https://example.com/2026/13/x", // no 13th month
      "https://example.com/1999/05/x", // before 2000
      "https://example.com/sku-2026/09x/", // not whole parts of the path
      "https://example.com/?date=2026/09/", // the query is not the path
      "not a url",
    ]) {
      expect(monthFromAddress(url), url).toBeNull();
    }
  });
});

describe("withSourceDate", () => {
  it("keeps a stored date, and says it did not come from the address", () => {
    const stored = new Date("2025-03-12T00:00:00Z");
    expect(withSourceDate({ sourceUrl: "https://a.com/2026/09/x", publishedAt: stored })).toEqual({ sourceUrl: "https://a.com/2026/09/x", publishedAt: stored, dateFromAddress: false });
  });
  it("uses the address month only when no date was stored", () => {
    const undated: { sourceUrl: string; publishedAt: Date | null } = { sourceUrl: "https://a.com/2026/09/x", publishedAt: null };
    const row = withSourceDate(undated);
    expect(row.publishedAt?.toISOString()).toBe("2026-09-01T00:00:00.000Z");
    expect(row.dateFromAddress).toBe(true);
    expect(withSourceDate({ sourceUrl: "https://a.com/about", publishedAt: null })).toEqual({ sourceUrl: "https://a.com/about", publishedAt: null, dateFromAddress: false });
  });
});

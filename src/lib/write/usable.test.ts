import { describe, expect, it } from "vitest";
import { emailUse, isOwnMainPage, isRecentlyDated, oldestUsableDate } from "./usable";

const now = new Date("2026-12-07T08:00:00Z");
const domain = "mymindfulnutrition.com";

describe("isOwnMainPage", () => {
  it("accepts the company's home, about and shop pages, with or without www", () => {
    for (const url of [
      "https://mymindfulnutrition.com/",
      "https://www.mymindfulnutrition.com/pages/about-us",
      "https://mymindfulnutrition.com/collections/all",
      "https://shop.mymindfulnutrition.com/products/cocoa",
      "https://www.mymindfulnutrition.com/products.json?limit=1",
    ]) {
      expect(isOwnMainPage(url, domain), url).toBe(true);
    }
  });
  it("refuses the company's blog, news and press pages, and other sites", () => {
    for (const url of [
      "https://www.mymindfulnutrition.com/blogs/mindful-living/mindful-nutrition-now-available-at-target-stores-nationwide",
      "https://mymindfulnutrition.com/news/target",
      "https://mymindfulnutrition.com/pages/press",
      "https://techcrunch.com/2026/03/01/mindful",
      "https://notmymindfulnutrition.com/",
    ]) {
      expect(isOwnMainPage(url, domain), url).toBe(false);
    }
  });
});

describe("isRecentlyDated", () => {
  it("is true inside the last 24 months, false before, in the future, or without a date", () => {
    expect(oldestUsableDate(now).toISOString()).toBe("2024-12-07T08:00:00.000Z");
    expect(isRecentlyDated(new Date("2025-03-01"), now)).toBe(true);
    expect(isRecentlyDated(new Date("2024-12-08"), now)).toBe(true);
    expect(isRecentlyDated(new Date("2024-12-06"), now)).toBe(false);
    expect(isRecentlyDated(new Date("2027-01-01"), now)).toBe(false);
    expect(isRecentlyDated(null, now)).toBe(false);
  });
});

describe("emailUse", () => {
  // The real Mindful Nutrition fact: "at Target stores nationwide" came from an undated blog post.
  it("refuses a fact from an undated blog post or article, and says why", () => {
    const blog = { sourceUrl: "https://www.mymindfulnutrition.com/blogs/mindful-living/now-at-target", publishedAt: null };
    expect(emailUse(blog, domain, now)).toEqual({ usable: false, reason: "it comes from an article or page with no date" });
    const article = { sourceUrl: "https://example-news.com/mindful", publishedAt: null };
    expect(emailUse(article, domain, now).usable).toBe(false);
  });
  it("accepts the same blog post when it is dated within 24 months", () => {
    expect(emailUse({ sourceUrl: "https://www.mymindfulnutrition.com/blogs/x", publishedAt: new Date("2026-03-01") }, domain, now)).toEqual({ usable: true });
  });
  it("accepts an undated fact from the company's own main pages", () => {
    expect(emailUse({ sourceUrl: "https://mymindfulnutrition.com/", publishedAt: null }, domain, now)).toEqual({ usable: true });
  });
  it("refuses an article older than 24 months, or dated in the future", () => {
    expect(emailUse({ sourceUrl: "https://example-news.com/a", publishedAt: new Date("2023-05-01") }, domain, now)).toEqual({
      usable: false,
      reason: "its source is more than 24 months old",
    });
    expect(emailUse({ sourceUrl: "https://example-news.com/a", publishedAt: new Date("2027-05-01") }, domain, now)).toEqual({
      usable: false,
      reason: "its source date is in the future",
    });
  });
});

import { describe, expect, it } from "vitest";
import { normalizeForMatch, verifyQuote } from "./verify-quote";

const PAGE = `
  About Hearth & Co.
  We are a family-owned candle company based in Austin, Texas.
  Our founder, Maria Alvarez, started Hearth in 2019 — and we now ship to “all fifty states”.
  We’re hiring a Finance Manager to join our operations team.
`;

describe("verifyQuote: accepted", () => {
  it("accepts an exact quote", () => {
    expect(verifyQuote("a family-owned candle company based in Austin, Texas", PAGE)).toEqual({ verified: true });
  });

  it("ignores differences in spacing and line breaks", () => {
    expect(verifyQuote("We are   a family-owned\n candle company", PAGE).verified).toBe(true);
  });

  it("treats a non-breaking space on the page like a normal space", () => {
    expect(verifyQuote("We are a family-owned candle company", PAGE).verified).toBe(true);
  });

  it("ignores differences in upper and lower case", () => {
    expect(verifyQuote("WE ARE A FAMILY-OWNED CANDLE COMPANY BASED IN AUSTIN", PAGE).verified).toBe(true);
  });

  it("treats curly and straight quote marks as the same", () => {
    expect(verifyQuote('we now ship to "all fifty states"', PAGE).verified).toBe(true);
    expect(verifyQuote("We're hiring a Finance Manager", PAGE).verified).toBe(true);
  });

  it("treats em dashes, en dashes and hyphens as the same", () => {
    expect(verifyQuote("started Hearth in 2019 - and we now ship", PAGE).verified).toBe(true);
    expect(verifyQuote("started Hearth in 2019 – and we now ship", PAGE).verified).toBe(true);
    expect(verifyQuote("a family–owned candle company", PAGE).verified).toBe(true);
  });

  it("accepts a quote the model wrapped in quotation marks or dots", () => {
    expect(verifyQuote('"We are a family-owned candle company"', PAGE).verified).toBe(true);
    expect(verifyQuote("...based in Austin, Texas.", PAGE).verified).toBe(true);
  });
});

describe("verifyQuote: rejected", () => {
  it("rejects an invented quote", () => {
    const result = verifyQuote("Hearth raised a $5 million Series A led by Sequoia", PAGE);
    expect(result).toEqual({ verified: false, reason: "the quote was not found on the page" });
  });

  it("rejects a quote that changes a fact", () => {
    // The page says Austin, Texas. A model that "remembers" Denver must not get through.
    expect(verifyQuote("a family-owned candle company based in Denver, Colorado", PAGE).verified).toBe(false);
  });

  it("rejects a paraphrase", () => {
    expect(verifyQuote("The company is run by a family in Austin and sells candles", PAGE).verified).toBe(false);
  });

  it("rejects a quote that stitches two separate sentences together", () => {
    expect(verifyQuote("a family-owned candle company based in Austin, Texas and we now ship", PAGE).verified).toBe(false);
  });

  it("rejects a quote that is too short to prove anything", () => {
    const result = verifyQuote("Texas", PAGE);
    expect(result).toEqual({ verified: false, reason: "the quote is too short to prove anything" });
  });

  it("rejects an empty quote", () => {
    expect(verifyQuote("   ", PAGE).verified).toBe(false);
  });

  it("rejects a quote that is far too long", () => {
    const longPage = "word ".repeat(400);
    const result = verifyQuote(longPage, longPage);
    expect(result).toEqual({ verified: false, reason: "the quote is too long" });
  });

  it("rejects everything when the page text is empty", () => {
    expect(verifyQuote("a family-owned candle company", "").verified).toBe(false);
  });
});

describe("verifyQuote: people", () => {
  it("accepts a quote that contains the person's name", () => {
    const result = verifyQuote("Our founder, Maria Alvarez, started Hearth in 2019", PAGE, { mustContain: "Maria Alvarez" });
    expect(result.verified).toBe(true);
  });

  it("rejects a quote that does not contain the person's name", () => {
    const result = verifyQuote("We are a family-owned candle company", PAGE, { mustContain: "Maria Alvarez" });
    expect(result).toEqual({ verified: false, reason: "the person's name is not in the quote" });
  });
});

describe("verifyQuote: pages written by someone else", () => {
  const filler = "Unrelated words about other things. ".repeat(60); // about 2,000 characters
  const ARTICLE = `Hearth & Co. is a candle brand. ${filler} Other Brand raised a $10 million seed round to expand its team.`;

  it("accepts a quote that sits next to the company's name", () => {
    const result = verifyQuote("Hearth & Co. is a candle brand", ARTICLE, {
      nearCompany: { names: ["Hearth & Co."] },
    });
    expect(result.verified).toBe(true);
  });

  it("rejects a fact that belongs to another brand mentioned far away in the article", () => {
    const result = verifyQuote("Other Brand raised a $10 million seed round", ARTICLE, {
      nearCompany: { names: ["Hearth & Co."] },
    });
    expect(result).toEqual({
      verified: false,
      reason: "the quote is not close to a mention of the company on that page",
    });
  });

  it("rejects when the company is not mentioned on the page at all", () => {
    const result = verifyQuote("Other Brand raised a $10 million seed round", ARTICLE, {
      nearCompany: { names: ["Totally Different Name"] },
    });
    expect(result.verified).toBe(false);
  });
});

describe("verifyQuote: normalization only (Phase 2d)", () => {
  // Real texts from growjo.com: the page text has words glued together and writes "and".
  const GROWJO = "Heart and Soil has 26Employees. Heart and Soil's estimated annual revenue is currently $3.6Mper year.";

  it("matches '&' with 'and', on either side", () => {
    expect(verifyQuote("Heart & Soil has 26Employees.", GROWJO).verified).toBe(true);
    expect(verifyQuote("Heart and Soil has 26Employees.", "Heart & Soil has 26Employees.").verified).toBe(true);
    expect(verifyQuote("Terms of AT&T Wireless service", "terms of AT & T wireless service").verified).toBe(true);
  });

  it("matches a quote with normal spaces against a page that glued the words together", () => {
    expect(verifyQuote("Heart and Soil has 26 Employees.", GROWJO).verified).toBe(true);
    expect(verifyQuote("estimated annual revenue is currently $3.6M per year.", GROWJO).verified).toBe(true);
  });

  it("matches the other way round: a page with spaces, a quote that glued words", () => {
    expect(verifyQuote("Heart and Soil has 26Employees.", "Heart and Soil has 26 Employees.").verified).toBe(true);
  });

  it("still rejects a quote that changes a character, even when spaces are ignored", () => {
    expect(verifyQuote("Heart and Soil has 27 Employees.", GROWJO)).toEqual({ verified: false, reason: "the quote was not found on the page" });
    expect(verifyQuote("Heart and Soil has 26 Workers.", GROWJO).verified).toBe(false);
    // Spaces may be missing, but a space between digits is never ignored: "2 6" is not "26".
    expect(verifyQuote("Heart and Soil has 2 6 Employees.", GROWJO).verified).toBe(false);
  });

  it("measures the distance to the company's name in real characters, not in squashed ones", () => {
    // 1,000 real characters between the name and the quote, but only about 500 once spaces are removed.
    const far = `Heart and Soil is a brand. ${"a ".repeat(500)} The brand has 26Employees.`;
    const check = verifyQuote("The brand has 26 Employees.", far, { nearCompany: { names: ["Heart & Soil"] } });
    expect(check).toEqual({ verified: false, reason: "the quote is not close to a mention of the company on that page" });

    const near = `Heart and Soil is a brand. ${"a ".repeat(50)} The brand has 26Employees.`;
    expect(verifyQuote("The brand has 26 Employees.", near, { nearCompany: { names: ["Heart & Soil"] } }).verified).toBe(true);
  });

  it("finds the company name written with '&' on the page when the brand name says 'and'", () => {
    const page = "Heart & Soil Supplements is a brand. It has 26Employees.";
    expect(verifyQuote("It has 26 Employees.", page, { nearCompany: { names: ["Heart and Soil"] } }).verified).toBe(true);
  });
});

describe("normalizeForMatch", () => {
  it("treats '&' as 'and', with or without spaces around it", () => {
    expect(normalizeForMatch("Heart & Soil")).toBe("heart and soil");
    expect(normalizeForMatch("Heart&Soil")).toBe("heart and soil");
    expect(normalizeForMatch("Heart and Soil")).toBe("heart and soil");
  });

  it("removes invisible characters and soft hyphens", () => {
    expect(normalizeForMatch("can­cel​led")).toBe("cancelled");
  });

  it("turns the ellipsis character into three dots", () => {
    expect(normalizeForMatch("wait…")).toBe("wait...");
  });
});

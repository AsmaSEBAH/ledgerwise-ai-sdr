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

describe("normalizeForMatch", () => {
  it("removes invisible characters and soft hyphens", () => {
    expect(normalizeForMatch("can­cel​led")).toBe("cancelled");
  });

  it("turns the ellipsis character into three dots", () => {
    expect(normalizeForMatch("wait…")).toBe("wait...");
  });
});

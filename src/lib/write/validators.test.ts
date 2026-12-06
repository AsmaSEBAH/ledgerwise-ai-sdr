import { describe, expect, it } from "vitest";
import {
  findPriceMention,
  emailWordCount,
  MAX_EMAIL_WORDS,
  noPriceCheck,
  numbersIn,
  SIGNATURE,
  STOP_LINE,
  validateFirstEmail,
  wordCount,
  type DraftContext,
  type DraftToCheck,
} from "./validators";

describe("findPriceMention: things that must be refused", () => {
  const prices = [
    "It costs $500 a month.",
    "Plans start at 500 dollars.",
    "Our fee is 1,200 USD.",
    "About €300 per month.",
    "Just £99/mo for small shops.",
    "We charge 800 a month, so we can beat that.",
    "Under 500 a month? Yes.",
    "Pricing starts at a low flat fee.",
    "Our prices start low.",
    "Starting from the first month.",
    "What would it cost? Not much.",
    "That is a lot cheaper than most firms.",
    "We offer a discount for new clients.",
    "20% off the first quarter.",
    "Roughly $1M to $10M in revenue.", // a revenue range still contains money amounts: refused on purpose
    "It is free of charge.",
    "an affordable option",
    "Billed at 99/yr",
  ];
  for (const text of prices) {
    it(`refuses: ${text}`, () => expect(findPriceMention(text)).not.toBeNull());
  }
});

describe("findPriceMention: things that must pass", () => {
  const fine = [
    "Pricing depends on your setup and is covered on the intro call.",
    "I'd be happy to walk you through how it works on a 30-minute call.",
    "Every month, Ledgerwise categorizes transactions and reconciles the accounts.",
    "We keep the books for brands that sell on Shopify and Amazon.",
    "I'm an AI assistant working with Sam and the Ledgerwise team. Sam reads every conversation and can join anytime.",
    "Does Tuesday at 2:00 PM ET work?",
    "You are hiring a Finance Manager, so month-end may be getting busy.",
  ];
  for (const text of fine) {
    it(`allows: ${text}`, () => expect(findPriceMention(text)).toBeNull());
  }
});

describe("noPriceCheck", () => {
  it("fails with a plain-English reason that names what it found", () => {
    const result = noPriceCheck("It is $500.");
    expect(result.passed).toBe(false);
    expect(result.detail).toContain("never quotes a price");
  });
  it("passes clean text", () => {
    expect(noPriceCheck("Hello there.")).toEqual({ check: "no_price", passed: true });
  });
});

describe("small helpers", () => {
  it("counts words", () => {
    expect(wordCount("  one two\nthree  ")).toBe(3);
    expect(wordCount("")).toBe(0);
  });
  it("reads numbers without thousands separators", () => {
    expect(numbersIn("raised $5,000,000 in 2025 and hired 12.")).toEqual(["5000000", "2025", "12"]);
  });
});

// ---------- validateFirstEmail ----------

const context: DraftContext = {
  company: { name: "Hearth Candles", domain: "hearthcandles.com" },
  verifiedEvidenceIds: [10, 11, 12],
  // 10 is a confirmed why-now fact and 11 is about where they sell: both are specific. 12 is only
  // where the company is based, which is not specific enough on its own.
  specificEvidenceIds: [10, 11],
  evidenceText: new Map([
    [10, "Hearth Candles is hiring a Finance Manager. We are hiring a Finance Manager for our team of 12."],
    [11, "Hearth Candles launched in 40 Target stores in 2026."],
    [12, "Hearth Candles is based in Columbus, Ohio."],
  ]),
  checkNumbers: true,
};

const good = (): DraftToCheck => ({
  subject: "Hearth Candles and month-end",
  body: `Hi Jane,\n\nI saw Hearth Candles is hiring a Finance Manager. Would a 30-minute call make sense?\n\n${SIGNATURE}\n\n${STOP_LINE}`,
  evidenceIds: [10],
});

const byName = (results: ReturnType<typeof validateFirstEmail>, name: string) => results.find((r) => r.check === name);

describe("validateFirstEmail", () => {
  it("passes a clean draft", () => {
    const results = validateFirstEmail(good(), context);
    expect(results.filter((r) => !r.passed)).toEqual([]);
  });

  it("refuses a price anywhere, even in the subject", () => {
    const draft = { ...good(), subject: "Bookkeeping from $99" };
    expect(byName(validateFirstEmail(draft, context), "no_price")?.passed).toBe(false);
    const inBody = { ...good(), body: good().body.replace("Would a", "It is $99 a month. Would a") };
    expect(byName(validateFirstEmail(inBody, context), "no_price")?.passed).toBe(false);
  });

  it("refuses evidence that is not this company's verified evidence", () => {
    const result = byName(validateFirstEmail({ ...good(), evidenceIds: [10, 99] }, context), "evidence");
    expect(result?.passed).toBe(false);
    expect(result?.detail).toContain("99");
  });

  it("refuses a draft that cites no evidence at all", () => {
    expect(byName(validateFirstEmail({ ...good(), evidenceIds: [] }, context), "evidence")?.passed).toBe(false);
  });

  describe("the specific fact (a reason to write now is not required, a specific fact is)", () => {
    const noWhyNow = { ...context, specificEvidenceIds: [11] }; // only a "where they sell" fact is specific

    it("accepts an email built on a fact about where the company sells, with no why-now signal at all", () => {
      const result = byName(validateFirstEmail({ ...good(), evidenceIds: [11] }, noWhyNow), "specific_fact");
      expect(result?.passed).toBe(true);
    });

    it("refuses an email that cites only a fact that is not specific (where the company is based)", () => {
      const result = byName(validateFirstEmail({ ...good(), evidenceIds: [12] }, noWhyNow), "specific_fact");
      expect(result?.passed).toBe(false);
      expect(result?.detail).toContain("specific fact");
    });

    it("does not let an unconfirmed why-now fact (here fact 10) stand in for the specific fact", () => {
      const result = byName(validateFirstEmail({ ...good(), evidenceIds: [10, 12] }, noWhyNow), "specific_fact");
      expect(result?.passed).toBe(false);
    });

    it("accepts the email when one of several cited facts is specific", () => {
      expect(byName(validateFirstEmail({ ...good(), evidenceIds: [12, 11] }, noWhyNow), "specific_fact")?.passed).toBe(true);
    });

    it("accepts a confirmed why-now fact as the specific fact", () => {
      expect(byName(validateFirstEmail({ ...good(), evidenceIds: [10] }, context), "specific_fact")?.passed).toBe(true);
    });

    it("says nothing extra when no fact is cited at all: the evidence check already refuses it", () => {
      const results = validateFirstEmail({ ...good(), evidenceIds: [] }, context);
      expect(byName(results, "specific_fact")).toBeUndefined();
      expect(byName(results, "evidence")?.passed).toBe(false);
    });

    it("also applies to an email a person edited (the cited facts are the ones saved with the draft)", () => {
      const edited = validateFirstEmail({ ...good(), evidenceIds: [12] }, { ...noWhyNow, checkNumbers: false });
      expect(byName(edited, "specific_fact")?.passed).toBe(false);
    });
  });

  it("refuses an email of 90 words or more (greeting included, signature and stop line not), and accepts 89", () => {
    expect(MAX_EMAIL_WORDS).toBe(90);
    const filler = (n: number) => Array.from({ length: n }, () => "word").join(" ");
    // "Hi Jane," (2) + "Hearth Candles" (2) + filler.
    const at90 = `Hi Jane,\n\nHearth Candles ${filler(86)}\n\n${SIGNATURE}\n\n${STOP_LINE}`;
    expect(emailWordCount(at90)).toBe(90);
    expect(byName(validateFirstEmail({ ...good(), body: at90 }, context), "length")?.passed).toBe(false);
    const at89 = `Hi Jane,\n\nHearth Candles ${filler(85)}\n\n${SIGNATURE}\n\n${STOP_LINE}`;
    expect(byName(validateFirstEmail({ ...good(), body: at89 }, context), "length")?.passed).toBe(true);
  });

  it("refuses an email that never names the company (the brand in its address counts)", () => {
    const anonymous = { ...good(), body: good().body.replace("Hearth Candles", "your team") };
    expect(byName(validateFirstEmail(anonymous, context), "mentions_company")?.passed).toBe(false);
    const byDomain = { ...good(), body: good().body.replace("Hearth Candles", "hearthcandles") };
    expect(byName(validateFirstEmail(byDomain, context), "mentions_company")?.passed).toBe(true);
  });

  // The real Parasol Co. draft said "Parasol sells RashShield Diapers", as its own site does.
  it("accepts the company's name without its legal ending (Co., Inc., LLC)", () => {
    const parasol = { ...context, company: { name: "Parasol Co.", domain: "parasolco.com" } };
    const draft = { ...good(), body: good().body.replace("Hearth Candles", "Parasol") };
    expect(byName(validateFirstEmail(draft, parasol), "mentions_company")?.passed).toBe(true);
    const other = { ...good(), body: good().body.replace("Hearth Candles", "your team") };
    expect(byName(validateFirstEmail(other, parasol), "mentions_company")?.passed).toBe(false);
  });

  it("refuses an email without the signature or without the stop line at the end", () => {
    const noStop = { ...good(), body: good().body.replace(STOP_LINE, "") };
    expect(byName(validateFirstEmail(noStop, context), "signature_and_stop_line")?.passed).toBe(false);
    const noSignature = { ...good(), body: good().body.replace(SIGNATURE, "Sam") };
    expect(byName(validateFirstEmail(noSignature, context), "signature_and_stop_line")?.passed).toBe(false);
    const stopNotLast = { ...good(), body: `${good().body}\n\nP.S. Thanks!` };
    expect(byName(validateFirstEmail(stopNotLast, context), "signature_and_stop_line")?.passed).toBe(false);
  });

  it("refuses numbers that the cited facts do not contain", () => {
    const invented = { ...good(), body: good().body.replace("hiring a Finance Manager", "hiring 3 finance people") };
    const result = byName(validateFirstEmail(invented, { ...context, modelText: "Hearth Candles is hiring 3 finance people." }), "no_invented_numbers");
    expect(result?.passed).toBe(false);
    expect(result?.detail).toContain('"3"');
  });

  it("accepts numbers that the cited facts contain, and the 30-minute call", () => {
    const fine = validateFirstEmail(good(), { ...context, modelText: "Hearth Candles has a team of 12. A 30-minute call?" });
    expect(byName(fine, "no_invented_numbers")?.passed).toBe(true);
    const unrelated = validateFirstEmail({ ...good(), evidenceIds: [11] }, { ...context, modelText: "A team of 12?" });
    expect(byName(unrelated, "no_invented_numbers")?.passed).toBe(false); // 12 is in fact 10, which is not cited
  });

  it("skips the numbers check for text a person edited", () => {
    const edited = validateFirstEmail(good(), { ...context, checkNumbers: false, modelText: "7 7 7" });
    expect(byName(edited, "no_invented_numbers")).toBeUndefined();
  });
});

describe("validateFirstEmail: dates", () => {
  // Fact 11 comes from an article dated March 2025 (the date is part of the text the draft is checked against).
  const dated: DraftContext = {
    ...context,
    evidenceText: new Map([
      [10, "Hearth Candles is hiring a Finance Manager."],
      [11, "Hearth Candles plans 50 products in Target stores. Source date: March 2025."],
      [12, "Hearth Candles is based in Columbus, Ohio."],
    ]),
  };
  const withText = (text: string): DraftToCheck => ({
    subject: "Hearth Candles and Target",
    body: `Hi Jane,\n\n${text}\n\n${SIGNATURE}\n\n${STOP_LINE}`,
    evidenceIds: [11],
  });

  it("accepts a dated statement whose date is the source date", () => {
    const text = "In March 2025, Hearth Candles said it plans 50 products in Target stores. Would a 30-minute call make sense?";
    const results = validateFirstEmail(withText(text), { ...dated, modelText: text });
    expect(results.filter((r) => !r.passed)).toEqual([]);
  });

  it("refuses a word that depends on today's date, with the Little Spoon sentence as the model case", () => {
    const text = "Hearth Candles plans 50 products in Target stores by the end of this year. Would a 30-minute call make sense?";
    const result = byName(validateFirstEmail(withText(text), { ...dated, modelText: text }), "no_relative_time");
    expect(result?.passed).toBe(false);
    expect(result?.detail).toContain("this year");
  });

  it("refuses 'recently' in the subject too", () => {
    const draft = { ...withText("In March 2025, Hearth Candles planned a Target launch. Would a 30-minute call make sense?"), subject: "Hearth Candles recently in Target" };
    expect(byName(validateFirstEmail(draft, dated), "no_relative_time")?.passed).toBe(false);
  });

  it("still refuses it when a date stands next to the word", () => {
    const text = "In March 2025, Hearth Candles planned 50 products in Target stores by the end of this year.";
    expect(byName(validateFirstEmail(withText(text), { ...dated, modelText: text }), "no_relative_time")?.passed).toBe(false);
  });

  it("does not count the fixed stop line, which says 'just reply'", () => {
    expect(byName(validateFirstEmail(good(), context), "no_relative_time")?.passed).toBe(true);
  });

  it("also applies to a text a person edited (no numbers check there, but the rule stays)", () => {
    const text = "Congratulations, Hearth Candles is now in Target. Would a 30-minute call make sense?";
    const results = validateFirstEmail(withText(text), { ...dated, checkNumbers: false });
    expect(byName(results, "no_relative_time")?.passed).toBe(false);
    expect(byName(results, "dates_match_sources")).toBeUndefined();
  });

  it("refuses a month and year that no cited fact shows", () => {
    const text = "In June 2025, Hearth Candles said it plans 50 products in Target stores. Would a 30-minute call make sense?";
    const result = byName(validateFirstEmail(withText(text), { ...dated, modelText: text }), "dates_match_sources");
    expect(result?.passed).toBe(false);
    expect(result?.detail).toContain("June 2025");
  });

  it("refuses a month without a year", () => {
    const text = "In March, Hearth Candles said it plans 50 products in Target stores. Would a 30-minute call make sense?";
    expect(byName(validateFirstEmail(withText(text), { ...dated, modelText: text }), "no_relative_time")?.passed).toBe(false);
  });
});

import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { generalSentenceProblem, isPlatformOnly, offerProblems, openingProblems, stem, subjectProblem, unsupportedWords, wordsOf } from "./grounding";

const KB = readFileSync(path.join(process.cwd(), "docs", "ledgerwise-kb.md"), "utf8");
const charCharms = { name: "CharCharms", domain: "charcharms.com" };
const liquidYouth = { name: "Liquid Youth", domain: "myliquidyouth.com" };
const mindful = { name: "Mindful Nutrition", domain: "mymindfulnutrition.com" };

describe("words and stems", () => {
  it("reads lowercase words, splits hyphens and drops possessives and numbers", () => {
    expect(wordsOf("CharCharms' stick-on hooks, 20 flavors and Shopify's store")).toEqual(["charcharms", "stick", "on", "hooks", "flavors", "and", "shopify", "store"]);
  });
  it("brings word forms together", () => {
    expect(stem("accessories")).toBe(stem("accessory"));
    expect(stem("selling")).toBe(stem("sells"));
    expect(stem("categorize")).toBe(stem("categorizes"));
    expect(stem("reconcile")).toBe(stem("reconciles"));
    expect(stem("monthly")).toBe(stem("month"));
  });
});

describe("openingProblems: every word about the company comes from a cited fact", () => {
  const fact = "CharCharms sells water bottle accessories such as stick-on hooks and decorative charms.";

  it("accepts the fact in the writer's own order, with the company name and words like 'reported'", () => {
    expect(openingProblems("CharCharms sells decorative charms and stick-on hooks for water bottles.", [fact], charCharms)).toEqual([]);
    expect(openingProblems("Your site lists water bottle accessories such as decorative charms.", [fact], charCharms)).toEqual([]);
  });

  it("accepts a dated opening: the month and the source's name", () => {
    const dated = "CharCharms closed a deal on Shark Tank. Source date: March 2026. Source: sharktankblog.com.";
    expect(openingProblems("In March 2026, CharCharms closed a deal on Shark Tank, according to sharktankblog.com.", [dated], charCharms)).toEqual([]);
  });

  // The real Kosterina draft: the source is dailyovation.com.
  it("accepts the source's site name written as words, but not other words", () => {
    const kosterina = { name: "Kosterina", domain: "kosterina.com" };
    const fact = "Its Olive Oil Shots are available at select Whole Foods Market locations nationwide. Source date: June 2026. Source: dailyovation.com.";
    expect(openingProblems("In June 2026, Daily Ovation reported that Kosterina Olive Oil Shots are available at select Whole Foods Market locations nationwide.", [fact], kosterina)).toEqual([]);
    expect(openingProblems("In June 2026, Daily Ovation reported that Kosterina is growing.", [fact], kosterina)).toEqual(["growing"]);
  });

  // The real Liquid Youth draft.
  it("names every word the cited fact does not support", () => {
    const problems = openingProblems("As Liquid Youth sells on Shopify, managing multi-channel expansion can get complex.", ["Liquid Youth is powered by Shopify. Powered by Shopify"], liquidYouth);
    expect(problems).toEqual(["sells", "managing", "multi", "channel", "expansion", "get", "complex"]);
  });

  it("refuses growth, plans and needs that no fact states", () => {
    for (const sentence of ["CharCharms is growing fast.", "CharCharms plans to open stores.", "CharCharms needs help with its books."]) {
      expect(openingProblems(sentence, [fact], charCharms).length, sentence).toBeGreaterThan(0);
    }
  });
});

describe("generalSentenceProblem", () => {
  it("accepts a sentence about brands in general", () => {
    expect(generalSentenceProblem("Accessory brands usually spend month-end matching each payout to its orders.", charCharms)).toBeNull();
    const retailFact = ["Hearth Candles sells its candles through retailers such as Whole Foods."];
    expect(generalSentenceProblem("Candle brands with a retailer usually reconcile store payouts every month.", charCharms, retailFact)).toBeNull();
  });
  // The real Mindful Nutrition draft: its opening was about products, but the general sentence said
  // "Brands that add a retailer", which reads as "you added a retailer". No usable fact said so.
  it("refuses a situation (retailer, channel, funding, hiring, growth) that no cited fact is about", () => {
    const products = ["Mindful Nutrition sells hot cocoa mixes, fruit drink mixes, and protein powder."];
    expect(generalSentenceProblem("Brands that add a retailer often find month-end gets harder to close.", mindful, products)).toContain('"retailer"');
    for (const sentence of [
      "For e-commerce brands, every new channel adds transactions to their books.",
      "Brands that raise a round often find investors want monthly statements.",
      "Brands that are hiring often find month-end gets harder.",
      "Growing brands often find month-end gets harder.",
    ]) {
      expect(generalSentenceProblem(sentence, mindful, products), sentence).toContain("no cited fact");
    }
  });
  // The real iRESTORE draft: one device in the fact, "a wide product range" in the general sentence.
  it("refuses breadth or size (wide range, many, large) that no cited fact states", () => {
    const iRestore = { name: "iRESTORE", domain: "irestore.com" };
    const oneDevice = ["The company sells the iRESTORE Elite, a 500 diodes hair growth device."];
    for (const sentence of ["Brands with a wide product range often find month-end takes longer to close.", "Brands with many products find month-end harder.", "Large brands often need more help."]) {
      expect(generalSentenceProblem(sentence, iRestore, oneDevice), sentence).toContain("no cited fact");
    }
  });
  it("refuses a sentence about the prospect, a sentence without a general subject, or two sentences", () => {
    expect(generalSentenceProblem("As you grow, your books get harder.", charCharms)).toContain('"you"');
    expect(generalSentenceProblem("Brands like CharCharms often find month-end harder.", charCharms)).toContain("names CharCharms");
    expect(generalSentenceProblem("Month-end gets harder with each channel.", charCharms)).toContain("general");
    expect(generalSentenceProblem("Brands grow. Books get harder.", charCharms)).toContain("ONE sentence");
    expect(generalSentenceProblem("  ", charCharms)).toContain("missing");
  });
});

describe("offerProblems: the offer says only what the knowledge base says", () => {
  it("accepts the knowledge base's own words and the question about a call", () => {
    const offer =
      "Ledgerwise does monthly bookkeeping for US e-commerce brands: every month we categorize transactions, reconcile the accounts and send monthly financial statements. Would a 30-minute intro call make sense?";
    expect(offerProblems(offer, KB, [], charCharms)).toEqual([]);
  });
  it("refuses a claim about the company or a promise the knowledge base does not make", () => {
    expect(offerProblems("Since you are expanding, Ledgerwise can save you time. Would a 30-minute intro call make sense?", KB, [], charCharms)).toEqual(
      expect.arrayContaining(["expanding", "save"]),
    );
  });
});

describe("subjectProblem", () => {
  const facts = ["Mindful Nutrition sells hot cocoa mixes."];
  it("refuses 'Bookkeeping for X' and a subject with nothing from the fact", () => {
    expect(subjectProblem("Bookkeeping for Mindful Nutrition", facts, mindful)).toContain("generic");
    expect(subjectProblem("Mindful Nutrition and Ledgerwise", facts, mindful)).toContain("must name something");
    expect(subjectProblem("Quick question", facts, mindful)).toContain("must name something");
  });
  it("accepts a subject about the fact", () => {
    expect(subjectProblem("Mindful Nutrition's hot cocoa mixes", facts, mindful)).toBeNull();
  });
});

describe("isPlatformOnly", () => {
  it("is true for facts that only name the store platform or say the company sells online (real facts)", () => {
    expect(isPlatformOnly("Liquid Youth is powered by Shopify.", liquidYouth)).toBe(true);
    expect(isPlatformOnly("The online store runs on Shopify (its product list is published the way Shopify stores do).", charCharms)).toBe(true);
    expect(isPlatformOnly("Mindful Nutrition sells its products online through its own website.", mindful)).toBe(true);
  });
  it("is false when the fact names something real", () => {
    expect(isPlatformOnly("CharCharms sells water bottle accessories such as stick-on hooks and decorative charms.", charCharms)).toBe(false);
    expect(isPlatformOnly("Mindful Nutrition sells its products online through its website and at Target stores nationwide.", mindful)).toBe(false);
  });
});

describe("unsupportedWords", () => {
  it("allows extra words only when they are given", () => {
    expect(unsupportedWords("quick chat", ["nothing"])).toEqual(["quick", "chat"]);
    expect(unsupportedWords("quick chat", ["nothing"], new Set(["quick", "chat"]))).toEqual([]);
  });
});

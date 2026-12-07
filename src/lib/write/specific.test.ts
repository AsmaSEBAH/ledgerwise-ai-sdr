import { describe, expect, it } from "vitest";
import { openingWhyNow, specificEvidenceIds, whyNowEvidenceIds } from "./specific";

const company = { name: "Hearth Candles", domain: "hearthcandles.com" };
const facts = [
  { id: 1, category: "products", fact: "Hearth Candles sells soy candles and wax melts." },
  { id: 2, category: "location", fact: "Hearth Candles is based in Austin, Texas." },
  { id: 3, category: "hiring", fact: "Hearth Candles has an open job for a Finance Manager." },
  { id: 4, category: "sales_channels", fact: "Hearth Candles sells at Whole Foods stores." },
  { id: 5, category: "funding", fact: "Hearth Candles raised a seed round." },
  { id: 6, category: "size", fact: "About 12 employees." },
  { id: 7, category: "contact", fact: "Jane Doe is founder at Hearth Candles." },
  { id: 8, category: "platform", fact: "The online store runs on Shopify (its product list is published the way Shopify stores do)." },
];

const answer = (criterion: string, verdict: "yes" | "no" | "unknown", evidenceIds: number[]) => ({ criterion, verdict, evidenceIds });

describe("whyNowEvidenceIds", () => {
  it("returns the facts behind a confirmed why-now signal", () => {
    const criteria = [answer("hiring_finance_ops", "yes", [3]), answer("recent_funding", "yes", [5])];
    expect(whyNowEvidenceIds(facts, criteria)).toEqual([3, 5]);
  });

  it("ignores signals that are not confirmed (a hiring fact for another kind of job is not a reason to write)", () => {
    const criteria = [answer("hiring_finance_ops", "unknown", [3]), answer("recent_funding", "no", [5])];
    expect(whyNowEvidenceIds(facts, criteria)).toEqual([]);
  });

  it("ignores answers that are not why-now signals", () => {
    expect(whyNowEvidenceIds(facts, [answer("us_based", "yes", [2]), answer("sells_online", "yes", [8])])).toEqual([]);
  });

  it("drops a fact that is no longer verified, and lists each fact once", () => {
    const criteria = [answer("hiring_finance_ops", "yes", [3, 99]), answer("new_channel", "yes", [3])];
    expect(whyNowEvidenceIds(facts, criteria)).toEqual([3]);
  });
});

describe("specificEvidenceIds", () => {
  it("counts what the company sells and where it sells, with no why-now signal at all", () => {
    expect(specificEvidenceIds(facts, [], company)).toEqual([1, 4]);
  });

  it("does not count location, size, platform, people, or an unconfirmed hiring or funding fact", () => {
    const ids = specificEvidenceIds(facts, [answer("hiring_finance_ops", "unknown", [3])], company);
    for (const generic of [2, 3, 5, 6, 7, 8]) expect(ids).not.toContain(generic);
  });

  it("adds the facts of a confirmed why-now signal", () => {
    expect(specificEvidenceIds(facts, [answer("recent_funding", "yes", [5])], company)).toEqual([1, 4, 5]);
  });

  it("is empty when the company has only generic facts", () => {
    expect(specificEvidenceIds([facts[1], facts[5]], [], company)).toEqual([]);
  });

  // Found in a real draft: Liquid Youth's only "where they sell" fact was "Powered by Shopify".
  it("never counts a fact that only names the store platform or says the company sells online", () => {
    const liquidYouth = { name: "Liquid Youth", domain: "myliquidyouth.com" };
    const platformOnly = [
      { id: 20, category: "sales_channels", fact: "Liquid Youth is powered by Shopify." },
      { id: 21, category: "sales_channels", fact: "Liquid Youth sells its products online through its own website." },
      { id: 22, category: "products", fact: "Liquid Youth runs an online store on Shopify." },
    ];
    expect(specificEvidenceIds(platformOnly, [], liquidYouth)).toEqual([]);
    // Even a confirmed why-now answer cannot make a platform-only fact specific.
    expect(specificEvidenceIds(platformOnly, [answer("new_channel", "yes", [20])], liquidYouth)).toEqual([]);
  });

  it("still counts a channel fact that names something real (a retailer, a country, a product)", () => {
    const mindful = { name: "Mindful Nutrition", domain: "mymindfulnutrition.com" };
    const real = [{ id: 30, category: "sales_channels", fact: "Mindful Nutrition sells its products online through its website and at Target stores nationwide." }];
    expect(specificEvidenceIds(real, [], mindful)).toEqual([30]);
  });
});

describe("openingWhyNow", () => {
  const now = new Date("2026-12-07T08:00:00Z");
  const criteria = [
    { criterion: "new_channel", verdict: "yes" as const, evidenceIds: [1, 2] },
    { criterion: "recent_funding", verdict: "yes" as const, evidenceIds: [3] },
    { criterion: "hiring_finance_ops", verdict: "unknown" as const, evidenceIds: [4] },
  ];

  // The real Glamazon Beauty case: Target's news page, dated September 2026 by its address.
  it("chooses the most recent confirmed, dated reason, with its month and situation", () => {
    const rows = [
      { id: 1, publishedAt: new Date("2026-09-01T00:00:00Z") },
      { id: 3, publishedAt: new Date("2026-03-10T00:00:00Z") },
    ];
    expect(openingWhyNow(rows, criteria, now)).toEqual({ id: 1, monthYear: "September 2026", criterion: "new_channel" });
  });

  it("ignores undated, too old and unconfirmed facts", () => {
    const rows = [
      { id: 2, publishedAt: null },
      { id: 3, publishedAt: new Date("2023-01-01T00:00:00Z") },
      { id: 4, publishedAt: new Date("2026-11-01T00:00:00Z") },
    ];
    expect(openingWhyNow(rows, criteria, now)).toBeNull();
  });
});

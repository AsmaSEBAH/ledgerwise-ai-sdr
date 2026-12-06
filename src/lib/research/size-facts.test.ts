import { describe, expect, it } from "vitest";
import { amountsIn, checkSizeFact } from "./size-facts";

const single = (value: number) => ({ value, rangeLow: null, rangeHigh: null, orMore: false });

describe("amountsIn", () => {
  it("reads plain numbers, thousands separators and scales", () => {
    const values = (text: string) => amountsIn(text).map((amount) => amount.value);
    expect(values("we have 250 employees")).toEqual([250]);
    expect(values("over 1,200 people")).toEqual([1200]);
    expect(values("$300m+ in annual revenue")).toEqual([300_000_000]);
    expect(values("$1.2 billion in sales")).toEqual([1_200_000_000]);
    expect(values("about 10k customers")).toEqual([10_000]);
    expect(values("revenue of 25 million")).toEqual([25_000_000]);
  });

  it("does not read a word that starts with m or b as a scale", () => {
    expect(amountsIn("300 more stores").map((amount) => amount.value)).toEqual([300]);
    expect(amountsIn("12 brands").map((amount) => amount.value)).toEqual([12]);
  });

  it("knows both ends of a range, and carries the scale back", () => {
    expect(amountsIn("51-200 employees")).toEqual([
      { value: 51, rangeLow: null, rangeHigh: 200, orMore: false },
      { value: 200, rangeLow: 51, rangeHigh: null, orMore: false },
    ]);
    expect(amountsIn("$1m-$5m in revenue")[1]).toEqual({ value: 5_000_000, rangeLow: 1_000_000, rangeHigh: null, orMore: false });
    expect(amountsIn("1 to 5 million in sales")[1]).toEqual({ value: 5_000_000, rangeLow: 1_000_000, rangeHigh: null, orMore: false });
  });

  it("reads 'hundreds' and 'thousands' as the lowest number they can mean, and 'or more'", () => {
    expect(amountsIn("hundreds of employees")).toEqual([{ ...single(200), orMore: true }]);
    expect(amountsIn("thousands of team members")).toEqual([{ ...single(2000), orMore: true }]);
  });

  it("notices 'or more' written as +, 'or more', 'over' and 'more than'", () => {
    const orMore = (text: string) => amountsIn(text).map((amount) => amount.orMore);
    expect(orMore("$10m+ in revenue")).toEqual([true]); // amountsIn reads lowercase, normalized text
    expect(orMore("$10 million+ revenue")).toEqual([true]);
    expect(orMore("1,000+ employees")).toEqual([true]);
    expect(orMore("500 or more employees")).toEqual([true]);
    expect(orMore("over 500 employees")).toEqual([true]);
    expect(orMore("more than $20 million in sales")).toEqual([true]);
    expect(orMore("250 employees")).toEqual([false]);
    expect(orMore("300 more stores")).toEqual([false]);
  });
});

describe("checkSizeFact", () => {
  it("accepts an employee count written in the quote", () => {
    expect(checkSizeFact("employees", 250, "ButcherBox has 250 employees.")).toEqual({ ok: true, value: 250, high: null, orMore: false });
    expect(checkSizeFact("employees", 12, "Our small team of 12 people packs every order.")).toMatchObject({ ok: true, value: 12 });
  });

  it("refuses a number that is not in the quote (the model cannot make a company bigger)", () => {
    expect(checkSizeFact("employees", 500, "ButcherBox has 250 employees.")).toEqual({ ok: false, reason: "the number is not in the quote" });
  });

  it("keeps the whole range, and the lower end as the number to decide with", () => {
    // Whichever end the model names, the result is the same: low 51 (used by the size decision), high 200.
    const expected = { ok: true, value: 51, high: 200, orMore: false };
    expect(checkSizeFact("employees", 200, "Company size: 51-200 employees")).toEqual(expected);
    expect(checkSizeFact("employees", 51, "Company size: 51-200 employees")).toEqual(expected);
  });

  it("keeps 'or more' for an open range", () => {
    expect(checkSizeFact("revenue", 10_000_000, "iRESTORE: $10M+ in annual revenue")).toEqual({ ok: true, value: 10_000_000, high: null, orMore: true });
    expect(checkSizeFact("employees", 1000, "The company has 1,000+ employees")).toEqual({ ok: true, value: 1000, high: null, orMore: true });
  });

  it("keeps a revenue range written with dollar signs", () => {
    expect(checkSizeFact("revenue", 1_000_000, "Maya Brenner Designs generates an estimated $1M–$5M in annual sales")).toEqual({
      ok: true,
      value: 1_000_000,
      high: 5_000_000,
      orMore: false,
    });
  });

  it("accepts revenue in any common way of writing it", () => {
    const quote = "Our founders have scaled this business to $300M+ in annual revenue while being completely bootstrapped";
    expect(checkSizeFact("revenue", 300_000_000, quote)).toMatchObject({ ok: true, value: 300_000_000, orMore: true });
    expect(checkSizeFact("revenue", 1_200_000_000, "The company reported $1.2 billion in sales last year.")).toMatchObject({ ok: true, value: 1_200_000_000 });
    expect(checkSizeFact("revenue", 1_195_000_000, "The company reported $1.2 billion in sales last year.")).toMatchObject({ ok: true, value: 1_200_000_000 });
  });

  it("does not take a funding amount for revenue", () => {
    expect(checkSizeFact("revenue", 50_000_000, "The brand raised $50 million in a Series B led by L Catterton.")).toEqual({
      ok: false,
      reason: "the quote does not talk about revenue or sales",
    });
  });

  it("reads data-site text where words are glued together (real growjo.com quotes)", () => {
    expect(checkSizeFact("revenue", 38_100_000, "Clare V.'s estimated annual revenue is currently $38.1Mper year.")).toMatchObject({ ok: true, value: 38_100_000 });
    expect(checkSizeFact("revenue", 3_600_000, "Heart and Soil's estimated annual revenue is currently $3.6Mper year.")).toMatchObject({ ok: true, value: 3_600_000 });
    expect(checkSizeFact("employees", 152, "Clare V.has 152Employees.")).toMatchObject({ ok: true, value: 152 });
  });

  it("still does not read a glued word as a scale when there is no dollar sign", () => {
    expect(amountsIn("12months of sales").map((amount) => amount.value)).toEqual([12]);
  });

  it("needs words about people for an employee count", () => {
    expect(checkSizeFact("employees", 300, "We now ship to 300 stores.")).toEqual({ ok: false, reason: "the quote does not talk about employees" });
  });

  it("needs a number for employees and revenue", () => {
    expect(checkSizeFact("employees", null, "We have 250 employees.")).toEqual({ ok: false, reason: "no number was given" });
    expect(checkSizeFact("revenue", 0, "Revenue was $5M.")).toEqual({ ok: false, reason: "no number was given" });
  });

  it("checks the words of a public company or an owner, and keeps no number", () => {
    expect(checkSizeFact("public_company", null, "The company is publicly traded on the NASDAQ.")).toEqual({ ok: true, value: null, high: null, orMore: false });
    expect(checkSizeFact("public_company", null, "The company sells online and in stores.")).toMatchObject({ ok: false });
    expect(checkSizeFact("owned_by_large_group", null, "In 2021 the brand was acquired by Unilever.")).toEqual({ ok: true, value: null, high: null, orMore: false });
    expect(checkSizeFact("owned_by_large_group", null, "The brand sells in Target stores.")).toMatchObject({ ok: false });
  });
});

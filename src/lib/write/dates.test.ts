import { describe, expect, it } from "vitest";
import {
  datesMatchSourcesCheck,
  evidenceTextOf,
  findRelativeTime,
  monthYear,
  monthYearsIn,
  relativeTimeCheck,
  sourceDateText,
} from "./dates";

describe("findRelativeTime: words that depend on today's date are found", () => {
  const refused = [
    // The Little Spoon sentence that started this rule:
    "Little Spoon plans to sell 50 products in Target stores by the end of this year.",
    "I saw you recently launched a wholesale line.",
    "You raised money last year.",
    "Congratulations on the new store, and now on Amazon too.",
    "Your launch next month sounds busy.",
    "This quarter looks busy for you.",
    "You are currently hiring a finance manager.",
    "Your upcoming Target launch.",
    "Soon you will need month-end help.",
    "In the past few months you opened two stores.",
    "You raised a round two years ago.",
    "Over the last 12 months you grew fast.",
    "That was announced earlier this year.",
    "Year-end is close.",
    "By the end of the quarter you may need help.",
    "Today your brand sells on Shopify and Amazon.",
    "Your latest round was a seed round.",
    "At the moment you sell on Shopify.",
    "These days you sell in Target stores.",
  ];
  for (const text of refused) {
    it(`finds one in: ${text}`, () => expect(findRelativeTime(text).length).toBeGreaterThan(0));
  }
});

describe("findRelativeTime: ordinary sentences are left alone", () => {
  const fine = [
    "In March 2025, Little Spoon reported plans to sell 50 products in Target stores by the end of 2025.",
    "Every month, Ledgerwise categorizes transactions and reconciles the accounts.",
    "Ledgerwise does monthly bookkeeping for e-commerce brands.",
    "I can help with month-end close for Shopify brands.",
    "If this isn't relevant, just reply 'stop' and I won't email again.",
    "Would a 30-minute intro call make sense?",
    "You are based in Chicago and sell candles.",
    "I know your team sells on Amazon.",
    "It may help to compare how bookkeeping works.",
    "Your site lists candles, soaps and gift sets.",
    "In May 2025, they opened a store.", // a month WITH a year is a dated statement
    "On March 12, 2025 they announced a Target launch.",
    "The next step is a call.", // "next step" is not a time
  ];
  for (const text of fine) {
    it(`allows: ${text}`, () => expect(findRelativeTime(text)).toEqual([]));
  }
});

describe("findRelativeTime: a month without a year does not say which one", () => {
  it("finds a month that has no year", () => {
    expect(findRelativeTime("In March, they launched in Target.")).toEqual(["In March (no year)"]);
    expect(findRelativeTime("They raised money since June.")).toHaveLength(1);
    expect(findRelativeTime("They announced it on March 12.")).toHaveLength(1);
    expect(findRelativeTime("Back in mid-May they opened.")).toHaveLength(1);
  });

  it("accepts a month with a year, with or without a day", () => {
    expect(findRelativeTime("In March 2025 they launched.")).toEqual([]);
    expect(findRelativeTime("On March 12th, 2025 they launched.")).toEqual([]);
  });

  it("does not take the verb 'may' for the month", () => {
    expect(findRelativeTime("This may help in may be a good idea.")).toEqual([]);
    expect(findRelativeTime("In May they opened.")).toHaveLength(1);
  });

  it("does not take a brand named like a month for one, unless a preposition points at it", () => {
    expect(findRelativeTime("June makes a smart oven for small kitchens.")).toEqual([]);
    expect(findRelativeTime("August sells bags in Target.")).toEqual([]);
  });
});

describe("relativeTimeCheck", () => {
  it("passes a dated statement", () => {
    expect(relativeTimeCheck("In March 2025, Little Spoon said it plans 50 products in Target stores by the end of 2025.").passed).toBe(true);
  });

  it("fails with a plain reason that names the words and says what to do", () => {
    const result = relativeTimeCheck("Little Spoon plans to sell 50 products in Target stores by the end of this year.");
    expect(result.passed).toBe(false);
    expect(result.detail).toContain("this year");
    expect(result.detail).toContain("exact date");
  });

  it("still fails when a date stands next to the word: 'this year' would point at the wrong year", () => {
    const result = relativeTimeCheck("In March 2025, they planned 50 products in Target stores by the end of this year.");
    expect(result.passed).toBe(false);
  });

  it("leaves out the fixed lines it is told to ignore", () => {
    const stop = "If this isn't relevant, just reply 'stop' and I won't email again, soon.";
    expect(relativeTimeCheck(`Hello.\n${stop}`).passed).toBe(false);
    expect(relativeTimeCheck(`Hello.\n${stop}`, [stop]).passed).toBe(true);
  });
});

describe("source dates", () => {
  it("writes month and year in UTC, so the first of a month stays in its month", () => {
    expect(monthYear(new Date("2025-03-01T00:00:00Z"))).toBe("March 2025");
    expect(monthYear(new Date("2025-12-31T23:30:00Z"))).toBe("December 2025");
  });

  it("says 'unknown' without a date, and for an invalid one", () => {
    expect(sourceDateText(null)).toBe("unknown");
    expect(sourceDateText(new Date("not a date"))).toBe("unknown");
    expect(sourceDateText(new Date("2026-11-01T00:00:00Z"))).toBe("November 2026");
  });

  it("adds the source date to the text a draft is checked against, only when there is one", () => {
    const row = { fact: "They sell candles.", quote: "Hand-poured candles.", publishedAt: new Date("2025-03-12T10:00:00Z") };
    expect(evidenceTextOf(row)).toBe("They sell candles. Hand-poured candles. Source date: March 2025.");
    expect(evidenceTextOf({ ...row, publishedAt: null })).toBe("They sell candles. Hand-poured candles.");
  });
});

describe("monthYearsIn", () => {
  it("reads months with a year, with a day, abbreviated or not", () => {
    expect(monthYearsIn("In March 2025 and on June 3rd, 2024, then Sept. 2023 and Mar 2022.")).toEqual(["2025-03", "2024-06", "2023-09", "2022-03"]);
  });

  it("ignores a bare year and a month without a year", () => {
    expect(monthYearsIn("In 2025 they opened in March.")).toEqual([]);
  });
});

describe("datesMatchSourcesCheck", () => {
  const cited = ["Little Spoon plans 50 products in Target. Source date: March 2025."];

  it("passes a date that is the source date", () => {
    expect(datesMatchSourcesCheck("In March 2025, Little Spoon planned a Target launch.", cited).passed).toBe(true);
  });

  it("passes a date that is written in the fact or the quote", () => {
    expect(datesMatchSourcesCheck("In June 2024 they raised a seed round.", ["They raised a seed round in June 2024."]).passed).toBe(true);
  });

  it("fails a date no cited fact shows, and says which", () => {
    const result = datesMatchSourcesCheck("In June 2025, Little Spoon planned a Target launch.", cited);
    expect(result.passed).toBe(false);
    expect(result.detail).toContain("June 2025");
  });

  it("fails when the month is right but the year is not", () => {
    expect(datesMatchSourcesCheck("In March 2024, Little Spoon planned a launch.", cited).passed).toBe(false);
  });

  it("passes a text with no date at all", () => {
    expect(datesMatchSourcesCheck("Little Spoon sells baby food.", cited).passed).toBe(true);
  });
});

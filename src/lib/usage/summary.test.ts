import { describe, expect, it } from "vitest";
import { formatTokens, formatUsd, monthLabelNewYork, startOfMonthNewYork, tavilyCreditsUsed } from "./summary";

describe("startOfMonthNewYork", () => {
  it("is midnight on the 1st in New York: 05:00 UTC in winter", () => {
    expect(startOfMonthNewYork(new Date("2026-12-06T20:00:00Z")).toISOString()).toBe("2026-12-01T05:00:00.000Z");
    expect(startOfMonthNewYork(new Date("2026-01-15T12:00:00Z")).toISOString()).toBe("2026-01-01T05:00:00.000Z");
  });

  it("is 04:00 UTC in summer (daylight saving time)", () => {
    expect(startOfMonthNewYork(new Date("2026-07-20T12:00:00Z")).toISOString()).toBe("2026-07-01T04:00:00.000Z");
  });

  it("handles the months where the clocks change: November 2026 starts on daylight time, March on winter time", () => {
    // Clocks go back on Sunday 1 November 2026 at 2 AM, so midnight that day is still daylight time.
    expect(startOfMonthNewYork(new Date("2026-11-10T12:00:00Z")).toISOString()).toBe("2026-11-01T04:00:00.000Z");
    // Clocks go forward on Sunday 8 March 2026: the 1st is still winter time.
    expect(startOfMonthNewYork(new Date("2026-03-20T12:00:00Z")).toISOString()).toBe("2026-03-01T05:00:00.000Z");
  });

  it("uses the New York month, not the UTC month, near midnight", () => {
    // 2 AM UTC on 1 January is still the evening of 31 December in New York.
    expect(startOfMonthNewYork(new Date("2027-01-01T02:00:00Z")).toISOString()).toBe("2026-12-01T05:00:00.000Z");
    expect(monthLabelNewYork(new Date("2027-01-01T02:00:00Z"))).toBe("December 2026");
  });
});

describe("monthLabelNewYork", () => {
  it("writes the month and year", () => {
    expect(monthLabelNewYork(new Date("2026-12-06T20:00:00Z"))).toBe("December 2026");
  });
});

describe("tavilyCreditsUsed", () => {
  it("adds the search credits and one credit for every 5 pages read, to one decimal", () => {
    expect(tavilyCreditsUsed(104, 3)).toBe(104.6);
    expect(tavilyCreditsUsed(0, 0)).toBe(0);
    expect(tavilyCreditsUsed(10, 5)).toBe(11);
  });
});

describe("formatTokens", () => {
  it("shortens big numbers", () => {
    expect(formatTokens(0)).toBe("0");
    expect(formatTokens(850)).toBe("850");
    expect(formatTokens(123_456)).toBe("123K");
    expect(formatTokens(1_234_567)).toBe("1.2M");
  });
});

describe("formatUsd", () => {
  it("shows dollars and cents, and does not show a tiny amount as zero", () => {
    expect(formatUsd(0)).toBe("$0.00");
    expect(formatUsd(0.004)).toBe("less than $0.01");
    expect(formatUsd(0.8449)).toBe("$0.84");
    expect(formatUsd(12.5)).toBe("$12.50");
  });
});

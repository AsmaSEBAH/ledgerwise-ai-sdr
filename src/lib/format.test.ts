import { describe, expect, it } from "vitest";
import { formatCallTime, formatDay, formatNewYork, formatSourceDay } from "./format";

describe("formatNewYork", () => {
  it("shows UTC times in New York time with the zone label (winter: EST, UTC-5)", () => {
    expect(formatNewYork(new Date("2026-12-06T14:14:00Z"))).toBe("Dec 6, 2026, 9:14 AM EST");
  });

  it("uses daylight saving time in summer (EDT, UTC-4)", () => {
    expect(formatNewYork(new Date("2026-07-01T16:05:00Z"))).toBe("Jul 1, 2026, 12:05 PM EDT");
  });

  it("can move the date back a day", () => {
    expect(formatNewYork(new Date("2026-12-07T03:00:00Z"))).toBe("Dec 6, 2026, 10:00 PM EST");
  });
});

describe("formatDay", () => {
  it("shows only the date, in New York", () => {
    expect(formatDay(new Date("2026-03-10T12:00:00Z"))).toBe("Mar 10, 2026");
  });
});

describe("formatCallTime", () => {
  it("writes a call time for a prospect in New York time", () => {
    expect(formatCallTime(new Date("2026-12-08T16:00:00Z"))).toBe("Tuesday, Dec 8 at 11:00 AM ET");
  });

  it("uses the New York date, not the UTC date", () => {
    expect(formatCallTime(new Date("2026-12-09T01:30:00Z"))).toBe("Tuesday, Dec 8 at 8:30 PM ET");
  });
});

describe("formatSourceDay", () => {
  it("shows the calendar date a source gave, not the New York date", () => {
    // Midnight UTC on March 1 is still February 28 in New York: a source's date must not move.
    expect(formatSourceDay(new Date("2025-03-01T00:00:00Z"))).toBe("Mar 1, 2025");
    expect(formatDay(new Date("2025-03-01T00:00:00Z"))).toBe("Feb 28, 2025");
  });
});

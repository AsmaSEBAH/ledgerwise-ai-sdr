import { describe, expect, it } from "vitest";
import { formatDay, formatNewYork } from "./format";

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

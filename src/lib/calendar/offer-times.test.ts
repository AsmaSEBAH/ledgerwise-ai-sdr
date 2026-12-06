import { describe, expect, it } from "vitest";
import { newYorkTime, pickOfferTimes } from "./offer-times";

// "Now" is Sunday 6 Dec 2026, 10:00 AM New York (15:00 UTC). New York is UTC-5 in winter.
const NOW = new Date("2026-12-06T15:00:00Z");
/** A free time written in New York time (winter), as the calendar would return it in UTC. */
const at = (day: string, hour: number, minute = 0) => new Date(`${day}T${String(hour + 5).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00Z`).toISOString();
const dayOf = (iso: string) => newYorkTime(new Date(iso)).day;

describe("pickOfferTimes", () => {
  it("offers one time on each of the next three business days", () => {
    const slots = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"].flatMap((day) => [at(day, 9), at(day, 11), at(day, 14), at(day, 16)]);
    const picked = pickOfferTimes(slots, NOW);
    expect(picked.map(dayOf)).toEqual(["2026-12-07", "2026-12-08", "2026-12-09"]);
    expect(picked).toEqual([at("2026-12-07", 11), at("2026-12-08", 14), at("2026-12-09", 11)]);
  });

  it("never offers today, a weekend or a time outside 9 AM to 5 PM", () => {
    const slots = [at("2026-12-06", 14), at("2026-12-12", 11), at("2026-12-13", 11), at("2026-12-07", 8), at("2026-12-07", 18), at("2026-12-08", 10)];
    expect(pickOfferTimes(slots, NOW)).toEqual([at("2026-12-08", 10)]);
  });

  it("skips times less than 12 hours away", () => {
    const lateSunday = new Date("2026-12-07T04:00:00Z"); // Sunday 11 PM in New York
    // Monday 9 AM is 10 hours away and 10 AM is 11 hours away: both too soon. 11 AM is exactly 12 hours.
    expect(pickOfferTimes([at("2026-12-07", 9), at("2026-12-07", 10)], lateSunday)).toEqual([]);
    expect(pickOfferTimes([at("2026-12-07", 9), at("2026-12-07", 11)], lateSunday)).toEqual([at("2026-12-07", 11)]);
  });

  it("adds a second time on the same day, 90 minutes apart at least, when there are too few days", () => {
    const slots = [at("2026-12-07", 10), at("2026-12-07", 10, 30), at("2026-12-07", 13), at("2026-12-08", 11)];
    const picked = pickOfferTimes(slots, NOW);
    expect(picked).toHaveLength(3);
    expect(new Set(picked).size).toBe(3);
    const monday = picked.filter((iso) => dayOf(iso) === "2026-12-07").map((iso) => newYorkTime(new Date(iso)).minutes);
    expect(Math.abs(monday[0] - monday[1])).toBeGreaterThanOrEqual(90);
  });

  it("returns nothing when the calendar is full", () => {
    expect(pickOfferTimes([], NOW)).toEqual([]);
  });

  it("ignores values that are not dates", () => {
    expect(pickOfferTimes(["not a date", at("2026-12-08", 11)], NOW)).toEqual([at("2026-12-08", 11)]);
  });
});

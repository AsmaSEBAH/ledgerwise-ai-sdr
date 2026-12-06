import { describe, expect, it } from "vitest";
import { DISCOVERY_QUERIES, FUNDING_QUERIES, HIRING_QUERIES, NEW_CHANNEL_QUERIES } from "./queries";

describe("discovery queries", () => {
  it("has about 40 searches, each with its own id (the id is how a run remembers what is done)", () => {
    expect(DISCOVERY_QUERIES.length).toBeGreaterThanOrEqual(38);
    expect(new Set(DISCOVERY_QUERIES.map((query) => query.id)).size).toBe(DISCOVERY_QUERIES.length);
    expect(new Set(DISCOVERY_QUERIES.map((query) => query.query.toLowerCase())).size).toBe(DISCOVERY_QUERIES.length);
  });

  it("keeps the three signal groups, each well filled, and alternates them", () => {
    for (const group of [HIRING_QUERIES, FUNDING_QUERIES, NEW_CHANNEL_QUERIES]) expect(group.length).toBeGreaterThanOrEqual(12);
    expect(DISCOVERY_QUERIES.slice(0, 3).map((query) => query.signal)).toEqual(["hiring", "funding", "new_channel"]);
  });

  it("searches job boards for hiring, and only recent pages for funding and new channels", () => {
    for (const query of HIRING_QUERIES) expect(query.includeDomains?.length).toBeGreaterThan(0);
    for (const query of [...FUNDING_QUERIES, ...NEW_CHANNEL_QUERIES]) {
      expect(Boolean(query.timeRange) || Boolean(query.startDate)).toBe(true);
    }
  });

  it("reads Shark Tank recaps as round-ups from a FIXED start date (a date that moves would break the cache)", () => {
    const sharkTank = FUNDING_QUERIES.filter((query) => /shark tank/i.test(query.query));
    expect(sharkTank.length).toBeGreaterThanOrEqual(3);
    for (const query of sharkTank) {
      expect(query.roundup).toBe(true);
      expect(query.startDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it("includes the sources asked for: finsmes, modernretail, Amazon, Target, Whole Foods, Costco, Faire", () => {
    const text = DISCOVERY_QUERIES.map((query) => `${query.query} ${query.includeDomains?.join(" ") ?? ""}`).join(" | ").toLowerCase();
    for (const source of ["finsmes.com", "modernretail.co", "amazon", "target", "whole foods", "costco", "faire", "pre-seed"]) {
      expect(text).toContain(source);
    }
  });
});

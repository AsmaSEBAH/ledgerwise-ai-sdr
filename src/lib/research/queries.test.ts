import { describe, expect, it } from "vitest";
import { DISCOVERY_QUERIES, FUNDING_QUERIES, HIRING_QUERIES, NEW_CHANNEL_QUERIES } from "./queries";

describe("discovery queries", () => {
  it("has about 55 searches, each with its own id (the id is how a run remembers what is done)", () => {
    expect(DISCOVERY_QUERIES.length).toBeGreaterThanOrEqual(54);
    expect(new Set(DISCOVERY_QUERIES.map((query) => query.id)).size).toBe(DISCOVERY_QUERIES.length);
    expect(new Set(DISCOVERY_QUERIES.map((query) => query.query.toLowerCase())).size).toBe(DISCOVERY_QUERIES.length);
  });

  it("keeps the three signal groups, each well filled", () => {
    for (const group of [HIRING_QUERIES, FUNDING_QUERIES, NEW_CHANNEL_QUERIES]) expect(group.length).toBeGreaterThanOrEqual(12);
  });

  it("alternates funding and new-channel searches, and puts the hiring searches LAST (they found almost nothing)", () => {
    expect(DISCOVERY_QUERIES.slice(0, 4).map((query) => query.signal)).toEqual(["funding", "new_channel", "funding", "new_channel"]);
    const firstHiring = DISCOVERY_QUERIES.findIndex((query) => query.signal === "hiring");
    expect(firstHiring).toBe(DISCOVERY_QUERIES.length - HIRING_QUERIES.length);
    expect(DISCOVERY_QUERIES.slice(firstHiring).every((query) => query.signal === "hiring")).toBe(true);
  });

  it("keeps every search that was already run (their ids), so a rerun only runs the new ones", () => {
    const ids = new Set(DISCOVERY_QUERIES.map((query) => query.id));
    for (const id of ["funding-sharktank-s17", "funding-sharktank-s16", "channel-now-on-amazon", "channel-faire-launch", "hiring-v2-staff-accountant"]) {
      expect(ids.has(id)).toBe(true);
    }
  });

  it("adds about 15 searches of the kinds that worked: Shark Tank, 'as seen on', local news, Kickstarter", () => {
    const newOnes = DISCOVERY_QUERIES.filter((query) => /sharktank-(s18|blog|update|deals-this)|channel-sharktank|channel-local|funding-(kickstarter|indiegogo|crowdfunded)/.test(query.id));
    expect(newOnes.length).toBeGreaterThanOrEqual(14);
    expect(newOnes.length).toBeLessThanOrEqual(18);
    const text = newOnes.map((query) => query.query).join(" | ").toLowerCase();
    for (const kind of ["shark tank season 18", "update", "as seen on shark tank", "target", "walmart", "local", "kickstarter", "indiegogo"]) {
      expect(text).toContain(kind);
    }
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

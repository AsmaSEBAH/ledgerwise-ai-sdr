import { describe, expect, it } from "vitest";
import { CRITERIA, MAX_SCORE, type CriterionKey } from "@/lib/qualify/rubric";
import { scoreGuide } from "./score-guide";

describe("scoreGuide", () => {
  const guide = scoreGuide();

  it("adds up to the highest possible score: the basics plus the why-now cap", () => {
    const basics = guide.basics.reduce((sum, item) => sum + item.points, 0);
    expect(basics + guide.whyNowCap).toBe(MAX_SCORE);
    expect(guide.maxScore).toBe(100);
  });

  it("lists every scored criterion of the rubric exactly once, with the rubric's points", () => {
    const listed = [...guide.basics, ...guide.whyNow];
    const scored = (Object.keys(CRITERIA) as CriterionKey[]).filter((key) => CRITERIA[key].points > 0);
    expect(listed.map((item) => item.points).sort((a, b) => a - b)).toEqual(scored.map((key) => CRITERIA[key].points).sort((a, b) => a - b));
    expect(listed).toHaveLength(scored.length);
  });

  it("gives the why-now reasons together at most the cap, which is less than their sum", () => {
    const sum = guide.whyNow.reduce((total, item) => total + item.points, 0);
    expect(guide.whyNowCap).toBeLessThan(sum);
  });

  it("states the size limits from the rubric, in words", () => {
    const size = guide.basics.find((item) => item.label === "The right size");
    expect(size?.text).toContain("5 to 50 people");
    expect(size?.text).toContain("$1 million to $10 million");
    expect(size?.text).toContain("10 of 25 points");
    const big = guide.requirements.find((item) => item.label === "Not too big");
    expect(big?.text).toContain("More than 100 people");
    expect(big?.text).toContain("$20 million");
  });

  it("names the three requirements, and the four tiers in order with their thresholds", () => {
    expect(guide.requirements.map((item) => item.label)).toEqual(["Based in the US", "Sells online", "Not too big", "Not too small"]);
    expect(guide.tiers.map((tier) => tier.label)).toEqual(["Strong fit", "Good fit", "Weak fit", "Not a fit"]);
    expect(guide.tiers.map((tier) => tier.range)).toEqual(["70 or more", "50 to 69", "30 to 49", "under 30, or a failed requirement"]);
  });

  it("uses no technical words", () => {
    const text = JSON.stringify(guide);
    for (const word of ["LLM", "JSON", "pipeline", "gate", "evidence", "verdict"]) expect(text).not.toContain(word);
  });
});

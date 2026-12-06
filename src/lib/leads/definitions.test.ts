import { describe, expect, it } from "vitest";
import { fitsProfile, LEAD_TABS, needsACheck, readTab, readyForOutreach } from "./definitions";

describe("what fits", () => {
  it("fits the profile = Strong, Good or Weak fit; a Not a fit never fits", () => {
    expect(fitsProfile("strong")).toBe(true);
    expect(fitsProfile("good")).toBe(true);
    expect(fitsProfile("weak")).toBe(true);
    expect(fitsProfile("not_a_fit")).toBe(false);
  });

  it("ready for outreach = Strong or Good fit AND a named contact", () => {
    expect(readyForOutreach("strong", true)).toBe(true);
    expect(readyForOutreach("good", true)).toBe(true);
  });

  it("a Strong or Good fit with nobody to write to is not ready (it stays a lower-priority fit)", () => {
    expect(readyForOutreach("strong", false)).toBe(false);
    expect(readyForOutreach("good", false)).toBe(false);
    expect(fitsProfile("good")).toBe(true);
  });

  it("a Weak fit or a Not a fit is never ready, even with a named contact", () => {
    expect(readyForOutreach("weak", true)).toBe(false);
    expect(readyForOutreach("not_a_fit", true)).toBe(false);
  });

  it("does not ask for a why-now signal: the function does not even take one", () => {
    expect(readyForOutreach.length).toBe(2); // tier and contact only
  });

  it("ready for outreach is always a subset of fits the profile", () => {
    for (const tier of ["strong", "good", "weak", "not_a_fit"] as const) {
      for (const contact of [true, false]) {
        if (readyForOutreach(tier, contact)) expect(fitsProfile(tier)).toBe(true);
      }
    }
  });

  it("needs a check only for a lead that fits and has an unconfirmed requirement", () => {
    expect(needsACheck("good", true)).toBe(true);
    expect(needsACheck("weak", true)).toBe(true);
    expect(needsACheck("good", false)).toBe(false);
    expect(needsACheck("not_a_fit", true)).toBe(false);
  });
});

describe("the leads tabs", () => {
  it("has the five tabs asked for, in order, each with one plain-English line", () => {
    expect(LEAD_TABS.map((item) => item.label)).toEqual(["Ready for outreach", "Fits (lower priority)", "Needs a check", "Not a fit", "All"]);
    for (const item of LEAD_TABS) {
      expect(item.line.length).toBeGreaterThan(20);
      expect(item.line).not.toMatch(/\b(LLM|pipeline|JSON|tier)\b/i);
    }
  });

  it("opens Ready for outreach for a missing, unknown or old tab name", () => {
    expect(readTab(undefined)).toBe("ready");
    expect(readTab("qualified")).toBe("ready");
    expect(readTab("nonsense")).toBe("ready");
    expect(readTab("review")).toBe("review");
    expect(readTab("not_a_fit")).toBe("not_a_fit");
    expect(readTab(["lower", "all"])).toBe("lower");
  });
});

import { describe, expect, it } from "vitest";
import { GENERAL_SENTENCES, pickGeneralSentence, situationOf, type Situation } from "./general";
import { generalSentenceProblem } from "./grounding";

// A cited fact for each situation: the approved sentence may name the situation only when the email
// opens with it. A "product" sentence must pass with no situation in the fact at all.
const FACT_OF: Record<Situation, string[]> = {
  product: ["Hearth Candles sells soy candles and wax melts."],
  new_channel: ["Hearth Candles added a new sales channel and started selling in more places."],
  recent_funding: ["Hearth Candles raised a seed round from investors."],
  hiring_finance_ops: ["Hearth Candles is hiring a staff accountant for its finance team (job post on its careers page)."],
};

describe("GENERAL_SENTENCES", () => {
  it("are all about brands in general, one sentence each, and claim nothing their situation does not support", () => {
    const company = { name: "Hearth Candles", domain: "hearthcandles.com" };
    for (const situation of Object.keys(GENERAL_SENTENCES) as Situation[]) {
      for (const sentence of GENERAL_SENTENCES[situation]) {
        expect(generalSentenceProblem(sentence, company, FACT_OF[situation]), `${situation}: ${sentence}`).toBeNull();
      }
    }
  });

  it("give every situation several sentences, all different", () => {
    const all = Object.values(GENERAL_SENTENCES).flat();
    expect(new Set(all).size).toBe(all.length);
    for (const list of Object.values(GENERAL_SENTENCES)) expect(list.length).toBeGreaterThanOrEqual(4);
  });
});

describe("pickGeneralSentence", () => {
  it("rotates by lead, so neighbouring leads get different sentences, and the same lead always the same", () => {
    const picks = [1, 2, 3, 4].map((id) => pickGeneralSentence("product", id));
    expect(new Set(picks).size).toBe(4);
    expect(pickGeneralSentence("product", 7)).toBe(pickGeneralSentence("product", 7));
  });
});

describe("situationOf", () => {
  it("maps the why-now criteria and falls back to product", () => {
    expect(situationOf("new_channel")).toBe("new_channel");
    expect(situationOf("recent_funding")).toBe("recent_funding");
    expect(situationOf("hiring_finance_ops")).toBe("hiring_finance_ops");
    expect(situationOf(null)).toBe("product");
    expect(situationOf("contact_found")).toBe("product");
  });
});

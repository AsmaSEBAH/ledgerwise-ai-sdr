import { describe, expect, it } from "vitest";
import { cleanModelText, cleanParts, composeEmailBody, greetingName, partsText } from "./compose";
import { SIGNATURE, STOP_LINE } from "./validators";

describe("greetingName", () => {
  it("takes the first name, keeping accents and apostrophes", () => {
    expect(greetingName("Jane Doe")).toBe("Jane");
    expect(greetingName("  Zoë  Martin ")).toBe("Zoë");
    expect(greetingName("D'Arcy Lee")).toBe("D'Arcy");
  });
  it("gives null when there is no usable name", () => {
    expect(greetingName(null)).toBeNull();
    expect(greetingName("")).toBeNull();
    expect(greetingName("3M Team")).toBeNull();
  });
  // Found in a real draft: "Dr. Lance Li" was greeted "Hi there".
  it('greets a doctor or professor by title and last name: "Dr. Lance Li" → "Dr. Li"', () => {
    expect(greetingName("Dr. Lance Li")).toBe("Dr. Li");
    expect(greetingName("Dr Lance Li")).toBe("Dr. Li");
    expect(greetingName("Prof. Ana María López")).toBe("Prof. López");
    expect(greetingName("Dr. Lance Li, MD")).toBe("Dr. Li");
    expect(composeEmailBody(greetingName("Dr. Lance Li"), "Text.").startsWith("Hi Dr. Li,")).toBe(true);
  });
  it("drops Mr, Mrs, Ms and uses the first name; a title alone is not a name", () => {
    expect(greetingName("Ms. Jane Doe")).toBe("Jane");
    expect(greetingName("Mr John Smith")).toBe("John");
    expect(greetingName("Dr.")).toBeNull();
    expect(greetingName("Jane Doe, PhD")).toBe("Jane");
  });
});

describe("cleanModelText", () => {
  it("removes a greeting, a sign-off, a signature and a stop line the model added", () => {
    const text = `Hi Jane,\n\nHearth Candles is hiring.\n\nBest,\nSam Carter, Ledgerwise\n\n${STOP_LINE}`;
    expect(cleanModelText(text)).toBe("Hearth Candles is hiring.");
  });
  it("keeps the real content and collapses extra blank lines", () => {
    expect(cleanModelText("First.\n\n\n\nSecond.")).toBe("First.\n\nSecond.");
  });
});

describe("composeEmailBody", () => {
  it("adds the greeting, the signature and the stop line, which is the last thing in the email", () => {
    const body = composeEmailBody("Jane", "Hearth Candles is hiring.");
    expect(body).toBe(`Hi Jane,\n\nHearth Candles is hiring.\n\n${SIGNATURE}\n\n${STOP_LINE}`);
    expect(body.endsWith(STOP_LINE)).toBe(true);
  });
  it('greets "Hi there" when no person is named', () => {
    expect(composeEmailBody(null, "Text.").startsWith("Hi there,")).toBe(true);
  });
});

describe("cleanParts and partsText", () => {
  it("puts the opening and the general sentence in one paragraph and the offer in the next", () => {
    const parts = cleanParts({ opening: "Hi Jane,\nIn March 2026, Hearth Candles raised a seed round.", general: " Brands that raise money often find the books fall behind. ", offer: "Would a 30-minute call make sense?\nBest," });
    expect(parts).toEqual({
      opening: "In March 2026, Hearth Candles raised a seed round.",
      general: "Brands that raise money often find the books fall behind.",
      offer: "Would a 30-minute call make sense?",
    });
    expect(partsText(parts)).toBe("In March 2026, Hearth Candles raised a seed round. Brands that raise money often find the books fall behind.\n\nWould a 30-minute call make sense?");
  });
});

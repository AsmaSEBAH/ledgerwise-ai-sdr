import { describe, expect, it } from "vitest";
import { estimateCostUsd, priceFor } from "./pricing";

const BEFORE_2027 = new Date("2026-12-06T12:00:00Z");
const FROM_2027 = new Date("2027-01-01T00:00:00Z");

describe("estimateCostUsd", () => {
  it("prices Gemini Flash at $0.75 in / $3.75 out per million tokens in 2026", () => {
    // 1M input + 1M output = 0.75 + 3.75
    expect(estimateCostUsd("gemini-3.8-flash", 1_000_000, 1_000_000, BEFORE_2027)).toBeCloseTo(4.5);
  });

  it("switches to the 2027 Gemini price on 1 Jan 2027", () => {
    expect(priceFor("gemini-3.8-flash", new Date("2026-12-31T23:59:59Z"))?.inputPerMillion).toBe(0.75);
    expect(priceFor("gemini-3.8-flash", FROM_2027)?.inputPerMillion).toBe(1.5);
    expect(estimateCostUsd("gemini-3.6-flash", 1_000_000, 1_000_000, FROM_2027)).toBeCloseTo(9);
  });

  it("prices the Flash-Lite models and Groq's gpt-oss-120b at their own list prices", () => {
    expect(estimateCostUsd("gemini-3.5-flash-lite", 1_000_000, 1_000_000, BEFORE_2027)).toBeCloseTo(2.8); // 0.30 + 2.50
    expect(estimateCostUsd("gemini-3.1-flash-lite", 1_000_000, 1_000_000, BEFORE_2027)).toBeCloseTo(1.75); // 0.25 + 1.50
    expect(estimateCostUsd("openai/gpt-oss-120b", 1_000_000, 1_000_000, BEFORE_2027)).toBeCloseTo(1.04); // 0.33 + 0.71
    // Flash-Lite prices do not change in 2027.
    expect(priceFor("gemini-3.1-flash-lite", FROM_2027)?.inputPerMillion).toBe(0.25);
  });

  it("uses the documented Large 4 stand-in price for Mistral", () => {
    expect(estimateCostUsd("mistral-medium-latest", 1_000_000, 1_000_000, BEFORE_2027)).toBeCloseTo(2.8);
  });

  it("scales with the number of tokens", () => {
    expect(estimateCostUsd("mistral-medium-latest", 2_000, 500, BEFORE_2027)).toBeCloseTo(0.00245);
  });

  it("returns null when the model or the token counts are unknown", () => {
    expect(estimateCostUsd("some-other-model", 100, 100)).toBeNull();
    expect(estimateCostUsd("gemini-3.8-flash", undefined, 100)).toBeNull();
    expect(estimateCostUsd("gemini-3.8-flash", 100, null)).toBeNull();
  });
});

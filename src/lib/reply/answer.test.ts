import { describe, expect, it, vi } from "vitest";
import { groundingChecks, produceAnswer, type ModelAnswer } from "./answer";
import { kb } from "./test-fixtures";

const good: ModelAnswer = {
  answerable: true,
  answer: "Ledgerwise does monthly bookkeeping for US e-commerce brands that sell on Shopify, Amazon or their own site. A short intro call is the best next step.",
  kbIds: ["K2", "K3", "K7"],
  reason: "KB covers it",
};
const writerOf = (...answers: ModelAnswer[]) => {
  let call = 0; // the last answer repeats if the writer is asked more often than we gave answers
  return vi.fn<(problems: string | null) => Promise<ModelAnswer>>(async () => answers[Math.min(call++, answers.length - 1)]);
};

describe("groundingChecks", () => {
  it("passes an answer that cites real facts and invents no number", () => {
    expect(groundingChecks(good, kb).every((check) => check.passed)).toBe(true);
  });
  it("refuses an answer with no citation or an unknown one", () => {
    expect(groundingChecks({ ...good, kbIds: [] }, kb)[0].passed).toBe(false);
    expect(groundingChecks({ ...good, kbIds: ["K99"] }, kb)[0].detail).toContain("K99");
  });
  it("refuses a number that no cited fact contains", () => {
    const checks = groundingChecks({ ...good, answer: "We have served 250 brands." }, kb);
    expect(checks.find((check) => check.check === "no_invented_numbers")).toMatchObject({ passed: false });
  });
  it("allows the 30-minute call", () => {
    expect(groundingChecks({ ...good, answer: "It is a 30-minute call." }, kb).every((check) => check.passed)).toBe(true);
  });
});

describe("produceAnswer", () => {
  it("returns the checked answer with greeting and signature added by code", async () => {
    const write = writerOf(good);
    const result = await produceAnswer({ write, kb, firstName: "Jane" });
    expect(result).toMatchObject({ ok: true, kbIds: ["K2", "K3", "K7"], attempts: 1 });
    if (result.ok) {
      expect(result.body.startsWith("Hi Jane,")).toBe(true);
      expect(result.body.endsWith("Sam Carter, Ledgerwise")).toBe(true);
    }
  });

  it("tells the model what was wrong and tries once more", async () => {
    const write = writerOf({ ...good, answer: "It costs $500 a month." }, good);
    const result = await produceAnswer({ write, kb, firstName: null });
    expect(result).toMatchObject({ ok: true, attempts: 2 });
    expect(write).toHaveBeenCalledTimes(2);
    expect(write.mock.calls[1][0]).toContain("never quotes a price");
  });

  it("gives up after the second failure: a person answers", async () => {
    const write = writerOf({ ...good, answer: "It costs $500 a month." });
    const result = await produceAnswer({ write, kb, firstName: null });
    expect(result.ok).toBe(false);
    expect(write).toHaveBeenCalledTimes(2);
  });

  it("does not retry when the knowledge base has no answer", async () => {
    const write = writerOf({ answerable: false, answer: "", kbIds: [], reason: "not covered" });
    const result = await produceAnswer({ write, kb, firstName: null });
    expect(result).toMatchObject({ ok: false, attempts: 1 });
    expect(write).toHaveBeenCalledTimes(1);
  });

  it("refuses an answer that claims to be a person", async () => {
    const write = writerOf({ ...good, answer: "I'm a real person and we do monthly bookkeeping." });
    expect((await produceAnswer({ write, kb, firstName: null })).ok).toBe(false);
  });
});

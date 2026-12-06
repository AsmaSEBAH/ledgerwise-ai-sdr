import { describe, expect, it } from "vitest";
import { ASSISTANT_RULES, DEMO_NOTE } from "./rules";

describe("the rules shown in Settings", () => {
  it("are the five Ledgerwise rules, in order", () => {
    expect(ASSISTANT_RULES.map((rule) => rule.title)).toEqual([
      "It never quotes a price.",
      "It never says anything untrue about a company.",
      "It stops when someone asks it to.",
      "It is honest about being an AI.",
      "When it is not sure, a person decides.",
    ]);
  });

  it("each say how the app makes sure of it", () => {
    for (const rule of ASSISTANT_RULES) expect(rule.how.length).toBeGreaterThan(120);
  });

  it("use plain words: nothing technical", () => {
    const text = [...ASSISTANT_RULES.flatMap((rule) => [rule.title, rule.how]), DEMO_NOTE].join(" ");
    for (const word of ["LLM", "JSON", "regex", "validator", "pipeline", "sandbox", "token", "API", "database"]) expect(text).not.toContain(word);
  });
});

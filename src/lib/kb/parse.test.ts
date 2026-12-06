import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { findPriceMention } from "@/lib/write/validators";
import { kbIds, parseKb } from "./parse";

// The real file Ledgerwise approved, read as the app reads it.
const markdown = readFileSync("docs/ledgerwise-kb.md", "utf8");
const kb = parseKb(markdown);

describe("the Ledgerwise knowledge base file", () => {
  it("has every fact the replies may cite", () => {
    const ids = kbIds(kb);
    for (const id of ["S1", "S2", "K1", "K2", "K3", "K4", "K5", "K6", "K7", "K8", "O1", "O2", "O3"]) expect(ids.has(id)).toBe(true);
  });

  it("marks the demo assumptions as placeholders", () => {
    expect(kb.facts.filter((fact) => fact.placeholder).map((fact) => fact.id)).toEqual(["K5", "K6"]);
  });

  it("reads the list of topics that always go to a human", () => {
    expect(kb.handoffTopics).toMatch(/Tax filing/);
    expect(kb.handoffTopics).toMatch(/NetSuite/);
  });

  it("contains no price: only K4's revenue range of typical clients (marked 'never a price') and K8's rule NAMING what never to say", () => {
    // K8 says: "Never give a number, a range, a 'starting at'..." so its first sentence is the fact.
    // An objection (O1-O3) starts by QUOTING what the prospect says ("what does it cost?"); what the
    // agent may say is the part after the quote.
    const text = (fact: { id: string; text: string }) => {
      if (fact.id === "K8") return fact.text.split(". Never")[0];
      if (fact.id.startsWith("O")) return fact.text.split(/["”]:\s/).slice(1).join(" ");
      return fact.text;
    };
    const rest = kb.facts.filter((fact) => fact.id !== "K4").map(text).join("\n");
    expect(findPriceMention(rest)).toBeNull();
    expect(kb.facts.find((fact) => fact.id === "K4")?.text).toContain("Never use these numbers as a price");
  });
});

describe("parseKb", () => {
  it("reads fact lines and ignores everything else", () => {
    const parsed = parseKb("# Title\n\n- K1. First fact.\n- not a fact\n- O9. (placeholder) Another.\n\n## Always hand to a human\n\nTax.\n");
    expect(parsed.facts).toEqual([
      { id: "K1", text: "First fact.", placeholder: false },
      { id: "O9", text: "(placeholder) Another.", placeholder: true },
    ]);
    expect(parsed.handoffTopics).toBe("Tax.");
  });
});

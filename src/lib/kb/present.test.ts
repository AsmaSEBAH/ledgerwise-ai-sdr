import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { kbForSettings } from "./present";
import { parseKb } from "./parse";

// The real file, as the app reads it.
const kb = parseKb(readFileSync("docs/ledgerwise-kb.md", "utf8"));
const shown = kbForSettings(kb);

describe("kbForSettings", () => {
  it("groups the facts under headings a salesperson understands, in the file's order", () => {
    expect(shown.groups.map((group) => group.title)).toEqual(["Who the emails come from", "About Ledgerwise", "The next step, and pricing", "When a prospect pushes back"]);
  });

  it("shows every fact of the file exactly once", () => {
    expect(shown.groups.flatMap((group) => group.facts)).toHaveLength(kb.facts.length);
  });

  it("marks the demo assumptions as 'to be confirmed' and removes the raw marker from their text", () => {
    const marked = shown.groups.flatMap((group) => group.facts).filter((fact) => fact.toBeConfirmed);
    expect(marked).toHaveLength(2);
    expect(shown.toBeConfirmed).toBe(2);
    for (const fact of marked) expect(fact.text).not.toMatch(/placeholder/i);
    expect(marked[0].text).toMatch(/^Every month, Ledgerwise categorizes transactions/);
  });

  it("leaves every other fact as written", () => {
    const k1 = shown.groups.flatMap((group) => group.facts).find((fact) => fact.text === "Ledgerwise is a US bookkeeping firm.");
    expect(k1?.toBeConfirmed).toBe(false);
  });

  it("gives the topics that always go to a person", () => {
    expect(shown.handoffTopics).toMatch(/Tax filing/);
  });

  it("shows no internal ids (K5, O3) in the facts", () => {
    for (const fact of shown.groups.flatMap((group) => group.facts)) expect(fact.text).not.toMatch(/^[A-Z]\d+\./);
  });

  it("names an unknown or missing heading instead of dropping its facts", () => {
    const odd = kbForSettings(parseKb("- K1. Before any heading.\n\n## Something new\n\n- K2. Under a new heading.\n"));
    expect(odd.groups.map((group) => group.title)).toEqual(["Other", "Something new"]);
  });
});

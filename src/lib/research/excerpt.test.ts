import { describe, expect, it } from "vitest";
import { excerptAround, firstChars, mentionsCompany } from "./excerpt";

describe("firstChars", () => {
  it("returns short text unchanged", () => {
    expect(firstChars("hello", 100)).toBe("hello");
  });

  it("cuts long text at a line break when there is one near the end", () => {
    const text = `${"a".repeat(90)}\n${"b".repeat(50)}`;
    expect(firstChars(text, 100)).toBe("a".repeat(90));
  });

  it("cuts at the limit when there is no good line break", () => {
    expect(firstChars("x".repeat(500), 100)).toHaveLength(100);
  });
});

describe("excerptAround", () => {
  const filler = "Lorem ipsum dolor sit amet. ".repeat(500); // about 14,000 characters

  it("returns short text unchanged", () => {
    expect(excerptAround("Hearth is a brand.", ["Hearth"])).toBe("Hearth is a brand.");
  });

  it("keeps the text around mentions of the company and drops the rest", () => {
    const text = `${filler}Hearth Candles raised a seed round in 2026.${filler}`;
    const excerpt = excerptAround(text, ["Hearth Candles"], 5000);
    expect(excerpt).toContain("Hearth Candles raised a seed round in 2026.");
    expect(excerpt.length).toBeLessThanOrEqual(5000 + 20);
  });

  it("finds the name whatever its capitalisation", () => {
    const text = `${filler}HEARTH CANDLES hired a controller.${filler}`;
    expect(excerptAround(text, ["Hearth Candles"], 5000)).toContain("HEARTH CANDLES hired a controller.");
  });

  it("only returns text that really is on the page", () => {
    const text = `${filler}Hearth Candles is based in Austin.${filler}`;
    const excerpt = excerptAround(text, ["Hearth Candles"], 5000);
    for (const part of excerpt.split("\n[...]\n")) expect(text.includes(part)).toBe(true);
  });

  it("falls back to the start of the page when the name is not found", () => {
    const text = `START ${filler}`;
    expect(excerptAround(text, ["Nobody Inc"], 2000).startsWith("START")).toBe(true);
  });
});

describe("mentionsCompany", () => {
  it("is true when the page names the company", () => {
    expect(mentionsCompany("We love Hearth & Co. candles", ["hearth & co."])).toBe(true);
  });
  it("is false otherwise, and for very short names", () => {
    expect(mentionsCompany("Nothing here", ["Hearth"])).toBe(false);
    expect(mentionsCompany("ab cd", ["ab"])).toBe(false);
  });
});

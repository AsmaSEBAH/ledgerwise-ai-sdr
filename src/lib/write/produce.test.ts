import { describe, expect, it } from "vitest";
import { produceDraft, type ModelDraft } from "./produce";
import { STOP_LINE } from "./validators";

const context = {
  company: { name: "Hearth Candles", domain: "hearthcandles.com" },
  verifiedEvidenceIds: [10, 12],
  specificEvidenceIds: [10],
  evidenceText: new Map([
    [10, "Hearth Candles is hiring a Finance Manager."],
    [12, "Hearth Candles is based in Columbus, Ohio."],
  ]),
};

const clean: ModelDraft = {
  subject: "Hearth Candles and month-end",
  body: "Hearth Candles is hiring a Finance Manager. Would a 30-minute call make sense?",
  evidenceIds: [10],
};
const withPrice: ModelDraft = { ...clean, body: "Hearth Candles gets bookkeeping for $99 a month." };

/** A fake model: returns the given drafts one by one and remembers what it was told. */
function fakeWriter(...drafts: ModelDraft[]) {
  const problemsSeen: (string | null)[] = [];
  let calls = 0;
  return {
    problemsSeen,
    get calls() {
      return calls;
    },
    write: async (problems: string | null) => {
      problemsSeen.push(problems);
      return drafts[Math.min(calls++, drafts.length - 1)];
    },
  };
}

describe("produceDraft", () => {
  it("asks the model once when the first draft passes, and adds the greeting and the stop line", async () => {
    const writer = fakeWriter(clean);
    const result = await produceDraft({ write: writer.write, firstName: "Jane", context });
    expect(result.ok).toBe(true);
    expect(result.attempts).toBe(1);
    expect(writer.calls).toBe(1);
    expect(result.body.startsWith("Hi Jane,")).toBe(true);
    expect(result.body.endsWith(STOP_LINE)).toBe(true);
  });

  it("regenerates ONCE with the reason when the first draft has a price, and keeps the good second draft", async () => {
    const writer = fakeWriter(withPrice, clean);
    const result = await produceDraft({ write: writer.write, firstName: null, context });
    expect(result.ok).toBe(true);
    expect(result.attempts).toBe(2);
    expect(writer.problemsSeen[0]).toBeNull();
    expect(writer.problemsSeen[1]).toContain("never quotes a price");
    expect(result.body).not.toContain("$");
  });

  it("gives up after the second failure: not ok, with the failing checks, so a person decides", async () => {
    const writer = fakeWriter(withPrice, withPrice);
    const result = await produceDraft({ write: writer.write, firstName: "Jane", context });
    expect(writer.calls).toBe(2); // never a third try
    expect(result.ok).toBe(false);
    expect(result.attempts).toBe(2);
    expect(result.checks.find((check) => check.check === "no_price")?.passed).toBe(false);
  });

  it("regenerates ONCE when the draft cites only a fact that is not specific, and tells the model why", async () => {
    const onlyLocation: ModelDraft = { ...clean, body: "Hearth Candles is based in Columbus, Ohio. Would a 30-minute call make sense?", evidenceIds: [12] };
    const writer = fakeWriter(onlyLocation, clean);
    const result = await produceDraft({ write: writer.write, firstName: null, context });
    expect(result.ok).toBe(true);
    expect(result.attempts).toBe(2);
    expect(writer.problemsSeen[1]).toContain("specific fact");
  });

  it("sends it to a person when the second draft is still not built on a specific fact", async () => {
    const onlyLocation: ModelDraft = { ...clean, body: "Hearth Candles is based in Columbus, Ohio. Would a 30-minute call make sense?", evidenceIds: [12] };
    const writer = fakeWriter(onlyLocation, onlyLocation);
    const result = await produceDraft({ write: writer.write, firstName: null, context });
    expect(writer.calls).toBe(2);
    expect(result.ok).toBe(false);
    expect(result.checks.find((check) => check.check === "specific_fact")?.passed).toBe(false);
  });

  it("treats evidence from another company as a failure too", async () => {
    const writer = fakeWriter({ ...clean, evidenceIds: [99] }, { ...clean, evidenceIds: [99] });
    const result = await produceDraft({ write: writer.write, firstName: null, context });
    expect(result.ok).toBe(false);
    expect(result.checks.find((check) => check.check === "evidence")?.passed).toBe(false);
  });
});

describe("produceDraft: dates", () => {
  const relative: ModelDraft = { ...clean, body: "Hearth Candles recently hired a Finance Manager. Would a 30-minute call make sense?" };

  it("regenerates ONCE when the draft says 'recently', and tells the model to write the date or leave it out", async () => {
    const writer = fakeWriter(relative, clean);
    const result = await produceDraft({ write: writer.write, firstName: null, context });
    expect(result.ok).toBe(true);
    expect(result.attempts).toBe(2);
    expect(writer.problemsSeen[1]).toContain("recently");
    expect(writer.problemsSeen[1]).toContain("exact date");
    expect(result.body).not.toContain("recently");
  });

  it("sends it to a person when the second draft still uses a word that depends on today's date", async () => {
    const writer = fakeWriter(relative, relative);
    const result = await produceDraft({ write: writer.write, firstName: null, context });
    expect(writer.calls).toBe(2);
    expect(result.ok).toBe(false);
    expect(result.checks.find((check) => check.check === "no_relative_time")?.passed).toBe(false);
  });

  it("accepts a dated statement when the source date is part of the evidence text", async () => {
    const dated = {
      ...context,
      evidenceText: new Map([
        [10, "Hearth Candles is hiring a Finance Manager. Source date: November 2026."],
        [12, "Hearth Candles is based in Columbus, Ohio."],
      ]),
    };
    const writer = fakeWriter({ ...clean, body: "In November 2026, a job post for a Finance Manager appeared on the Hearth Candles site. Would a 30-minute call make sense?" });
    const result = await produceDraft({ write: writer.write, firstName: null, context: dated });
    expect(result.ok).toBe(true);
    expect(result.attempts).toBe(1);
  });

  it("refuses a date the source does not show, even though the year is in the evidence", async () => {
    const dated = { ...context, evidenceText: new Map([[10, "Hearth Candles is hiring a Finance Manager. Source date: November 2026."], [12, "Based in Ohio."]]) };
    const wrong: ModelDraft = { ...clean, body: "In March 2026, a job post for a Finance Manager appeared on the Hearth Candles site. Would a 30-minute call make sense?" };
    const writer = fakeWriter(wrong, wrong);
    const result = await produceDraft({ write: writer.write, firstName: null, context: dated });
    expect(result.ok).toBe(false);
    expect(result.checks.find((check) => check.check === "dates_match_sources")?.passed).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { GENERAL_SENTENCES } from "./general";
import { produceDraft, type ModelDraft } from "./produce";
import { STOP_LINE } from "./validators";

const KB =
  "Ledgerwise is a US bookkeeping firm. Ledgerwise does monthly bookkeeping for e-commerce brands. " +
  "Every month, Ledgerwise categorizes transactions, reconciles the accounts and sends monthly financial statements. " +
  "The next step is a 30-minute intro call with the Ledgerwise team to understand the brand's setup.";

const context = {
  company: { name: "Hearth Candles", domain: "hearthcandles.com" },
  verifiedEvidenceIds: [10, 12],
  specificEvidenceIds: [10],
  evidenceText: new Map([
    [10, "Hearth Candles sells soy candles and wax melts at Whole Foods stores."],
    [12, "Hearth Candles is based in Columbus, Ohio."],
  ]),
  knowledgeBase: KB,
};

const clean: ModelDraft = {
  subject: "Hearth Candles at Whole Foods",
  opening: "Hearth Candles sells soy candles and wax melts at Whole Foods stores.",
  offer: "Ledgerwise does monthly bookkeeping for e-commerce brands. Would a 30-minute intro call make sense?",
  evidenceIds: [10],
};
// The approved product sentence (general.ts): code, not the model, puts it in every email.
const GENERAL = GENERAL_SENTENCES.product[0];
const withPrice: ModelDraft = { ...clean, offer: "Ledgerwise does bookkeeping for $99 a month. Would a 30-minute intro call make sense?" };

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

const failed = (result: Awaited<ReturnType<typeof produceDraft>>, name: string) => result.checks.find((check) => check.check === name)?.passed === false;

describe("produceDraft", () => {
  it("asks the model once when the first draft passes, and builds greeting, two paragraphs, signature and stop line", async () => {
    const writer = fakeWriter(clean);
    const result = await produceDraft({ write: writer.write, greeting: "Jane", general: GENERAL, context });
    expect(result.checks.filter((check) => !check.passed)).toEqual([]);
    expect(result.ok).toBe(true);
    expect(result.attempts).toBe(1);
    expect(writer.calls).toBe(1);
    expect(result.body.startsWith(`Hi Jane,\n\n${clean.opening} ${GENERAL}\n\n${clean.offer}`)).toBe(true);
    expect(result.body.endsWith(STOP_LINE)).toBe(true);
  });

  it("greets a doctor by title and last name", async () => {
    const result = await produceDraft({ write: fakeWriter(clean).write, greeting: "Dr. Li", general: GENERAL, context });
    expect(result.body.startsWith("Hi Dr. Li,")).toBe(true);
  });

  it("regenerates ONCE with the reason when the first draft has a price, and keeps the good second draft", async () => {
    const writer = fakeWriter(withPrice, clean);
    const result = await produceDraft({ write: writer.write, greeting: null, general: GENERAL, context });
    expect(result.ok).toBe(true);
    expect(result.attempts).toBe(2);
    expect(writer.problemsSeen[0]).toBeNull();
    expect(writer.problemsSeen[1]).toContain("never quotes a price");
    expect(result.body).not.toContain("$");
  });

  it("gives up after the second failure: not ok, with the failing checks, so a person decides", async () => {
    const writer = fakeWriter(withPrice, withPrice);
    const result = await produceDraft({ write: writer.write, greeting: "Jane", general: GENERAL, context });
    expect(writer.calls).toBe(2); // never a third try
    expect(result.ok).toBe(false);
    expect(result.attempts).toBe(2);
    expect(failed(result, "no_price")).toBe(true);
  });

  it("sends it to a person when the draft is built only on a fact that is not specific", async () => {
    const onlyLocation: ModelDraft = { ...clean, subject: "Columbus, Ohio", opening: "Hearth Candles is based in Columbus, Ohio.", evidenceIds: [12] };
    const writer = fakeWriter(onlyLocation, onlyLocation);
    const result = await produceDraft({ write: writer.write, greeting: null, general: GENERAL, context });
    expect(writer.calls).toBe(2);
    expect(result.ok).toBe(false);
    expect(writer.problemsSeen[1]).toContain("specific fact");
    expect(failed(result, "specific_fact")).toBe(true);
  });

  it("treats evidence from another company as a failure too", async () => {
    const writer = fakeWriter({ ...clean, evidenceIds: [99] }, { ...clean, evidenceIds: [99] });
    const result = await produceDraft({ write: writer.write, greeting: null, general: GENERAL, context });
    expect(result.ok).toBe(false);
    expect(failed(result, "evidence")).toBe(true);
  });
});

describe("produceDraft: no unsupported implications", () => {
  // Found in a real draft: "As Liquid Youth sells on Shopify, managing multi-channel expansion can get complex."
  it("refuses an opening that says more than the cited fact, and names the unsupported words", async () => {
    const liquid = {
      ...context,
      company: { name: "Liquid Youth", domain: "myliquidyouth.com" },
      evidenceText: new Map([[10, "Liquid Youth sells hydrating skincare serums. Powered by Shopify."]]),
      verifiedEvidenceIds: [10],
    };
    const implied: ModelDraft = {
      ...clean,
      subject: "Liquid Youth skincare serums",
      opening: "As Liquid Youth sells skincare serums, managing multi-channel expansion can get complex.",
    };
    const result = await produceDraft({ write: fakeWriter(implied, implied).write, greeting: null, general: GENERAL, context: liquid });
    expect(result.ok).toBe(false);
    const detail = result.checks.find((check) => check.check === "opening_grounded")?.detail ?? "";
    for (const word of ["multi", "channel", "expansion", "managing", "complex"]) expect(detail).toContain(`"${word}"`);
  });

  it("puts the approved general sentence between the opening and the offer: the model never writes it", async () => {
    const result = await produceDraft({ write: fakeWriter(clean).write, greeting: null, general: GENERAL, context });
    expect(result.body).toContain(`${clean.opening} ${GENERAL}

${clean.offer}`);
    expect(result.checks.find((check) => check.check === "general_is_general")?.passed).toBe(true);
  });

  it("refuses an offer that slips in a claim the knowledge base does not make", async () => {
    const offer = "Since Hearth Candles is scaling fast, Ledgerwise does monthly bookkeeping. Would a 30-minute intro call make sense?";
    const result = await produceDraft({ write: fakeWriter({ ...clean, offer }).write, greeting: null, general: GENERAL, context });
    expect(failed(result, "offer_grounded")).toBe(true);
    expect(result.checks.find((check) => check.check === "offer_grounded")?.detail).toContain('"scaling"');
  });

  it("refuses a generic subject line", async () => {
    const result = await produceDraft({ write: fakeWriter({ ...clean, subject: "Bookkeeping for Hearth Candles" }).write, greeting: null, general: GENERAL, context });
    expect(failed(result, "subject_specific")).toBe(true);
  });

  it("refuses an email of 90 words or more", async () => {
    const long = `${clean.opening} ${"Brands often find the books take time.".repeat(1)}`;
    const padded = `${long} ${"Hearth Candles sells soy candles at Whole Foods stores. ".repeat(6)}`;
    const result = await produceDraft({ write: fakeWriter({ ...clean, opening: padded }).write, greeting: null, general: GENERAL, context });
    expect(failed(result, "length")).toBe(true);
  });
});

describe("produceDraft: a dated reason to write now", () => {
  const funded = {
    ...context,
    specificEvidenceIds: [10, 11],
    verifiedEvidenceIds: [10, 11, 12],
    evidenceText: new Map([
      [10, "Hearth Candles sells soy candles and wax melts at Whole Foods stores."],
      [11, "Hearth Candles raised a seed round led by Acme Ventures. Source date: March 2026. Source: techcrunch.com."],
      [12, "Hearth Candles is based in Columbus, Ohio."],
    ]),
    datedWhyNow: new Map([[11, "March 2026"]]),
  };
  const opensWithFunding: ModelDraft = {
    ...clean,
    subject: "Hearth Candles seed round",
    opening: "In March 2026, TechCrunch reported that Hearth Candles raised a seed round led by Acme Ventures.",
    evidenceIds: [11],
  };

  it("accepts an email that opens with the dated reason to write now", async () => {
    const result = await produceDraft({ write: fakeWriter(opensWithFunding).write, greeting: null, general: GENERAL, context: funded });
    expect(result.checks.filter((check) => !check.passed)).toEqual([]);
  });

  it("refuses an email that ignores the dated reason to write now", async () => {
    const result = await produceDraft({ write: fakeWriter(clean, clean).write, greeting: null, general: GENERAL, context: funded });
    expect(failed(result, "opens_with_why_now")).toBe(true);
  });

  it("refuses the reason to write now without its date", async () => {
    const undated = { ...opensWithFunding, opening: "TechCrunch reported that Hearth Candles raised a seed round led by Acme Ventures." };
    const result = await produceDraft({ write: fakeWriter(undated, undated).write, greeting: null, general: GENERAL, context: funded });
    expect(failed(result, "opens_with_why_now")).toBe(true);
  });
});

describe("produceDraft: dates", () => {
  const relative: ModelDraft = { ...clean, opening: "Hearth Candles recently started selling soy candles at Whole Foods stores." };

  it("regenerates ONCE when the draft says 'recently', and tells the model to write the date or leave it out", async () => {
    const writer = fakeWriter(relative, clean);
    const result = await produceDraft({ write: writer.write, greeting: null, general: GENERAL, context });
    expect(result.ok).toBe(true);
    expect(result.attempts).toBe(2);
    expect(writer.problemsSeen[1]).toContain("recently");
    expect(writer.problemsSeen[1]).toContain("exact date");
    expect(result.body).not.toContain("recently");
  });

  it("refuses a date the source does not show", async () => {
    const dated = { ...context, evidenceText: new Map([[10, "Hearth Candles sells soy candles and wax melts at Whole Foods stores. Source date: November 2026."]]) };
    const wrong: ModelDraft = { ...clean, opening: "In March 2026, Hearth Candles sells soy candles and wax melts at Whole Foods stores." };
    const result = await produceDraft({ write: fakeWriter(wrong, wrong).write, greeting: null, general: GENERAL, context: dated });
    expect(result.ok).toBe(false);
    expect(failed(result, "dates_match_sources")).toBe(true);
  });
});

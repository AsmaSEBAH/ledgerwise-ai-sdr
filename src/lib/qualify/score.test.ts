import { describe, expect, it } from "vitest";
import { LLM_CRITERIA, type LlmCriterionKey, type Verdict } from "./rubric";
import { computeQualification, isQualified, sumPoints, tierForScore, type LlmJudgment, type ScoreInput } from "./score";

// Evidence IDs 1-10 are verified evidence of the company in these tests.
const VERIFIED = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

// size_fits is decided by code (size.ts), not judged by the model; the helpers turn it into `size`.
type Verdicts = Partial<Record<LlmCriterionKey | "size_fits", Verdict>>;

const TOO_BIG = "about 500 employees (estimate from zippia.com)";

function sizeFrom(verdict: Verdict = "unknown"): ScoreInput["size"] {
  if (verdict === "unknown") return { verdict, reason: "No size found.", evidenceIds: [], tooBigBecause: null };
  return { verdict, reason: `Size: ${verdict}.`, evidenceIds: [10], tooBigBecause: verdict === "no" ? TOO_BIG : null };
}

function judge(verdicts: Verdicts): LlmJudgment[] {
  return LLM_CRITERIA.map((criterion, index) => ({
    criterion,
    verdict: verdicts[criterion] ?? "unknown",
    reason: `Reason for ${criterion}.`,
    // Every yes/no cites one verified evidence row; unknown cites nothing.
    evidenceIds: (verdicts[criterion] ?? "unknown") === "unknown" ? [] : [index + 1],
  }));
}

function input(verdicts: Verdicts, extra: Partial<ScoreInput> = {}): ScoreInput {
  return {
    judgments: judge(verdicts),
    verifiedEvidenceIds: VERIFIED,
    contact: null,
    shopifyEvidenceId: null,
    size: sizeFrom(verdicts.size_fits),
    ...extra,
  };
}

const CONTACT = { name: "Maria Alvarez", role: "Founder", evidenceId: 9 };
const GATES_YES = { us_based: "yes", sells_online: "yes" } as const;

function pointsOf(result: ReturnType<typeof computeQualification>, criterion: string) {
  return result.criteria.find((item) => item.criterion === criterion)?.points;
}

describe("gates", () => {
  it("a failed gate means Not a fit, whatever else scores", () => {
    const result = computeQualification(
      input(
        { ...GATES_YES, us_based: "no", sells_direct_online: "yes", size_fits: "yes", hiring_finance_ops: "yes", recent_funding: "yes" },
        { contact: CONTACT },
      ),
    );
    expect(result.score).toBeGreaterThanOrEqual(70); // the points are still computed and shown
    expect(result.tier).toBe("not_a_fit");
    expect(result.needsReview).toBe(false);
    expect(result.summary).toBe("Not a fit: does not appear to be based in the US.");
  });

  it("a second failed gate is named too", () => {
    const result = computeQualification(input({ us_based: "no", sells_online: "no" }));
    expect(result.summary).toBe("Not a fit: does not appear to be based in the US and does not appear to sell online.");
  });

  it("an unknown gate raises the check flag but keeps the tier, and the lead still counts as qualified", () => {
    const result = computeQualification(
      input({ us_based: "unknown", sells_online: "yes", sells_direct_online: "yes", size_fits: "yes", hiring_finance_ops: "yes", recent_funding: "yes" }, { contact: CONTACT }),
    );
    expect(result.tier).toBe("strong");
    expect(result.needsReview).toBe(true);
    expect(result.summary).toContain("A person should check: based in the us");
    expect(isQualified(result.tier)).toBe(true);
  });

  it("does not flag a lead that is already Not a fit just because a gate is unknown", () => {
    const result = computeQualification(input({ us_based: "unknown", sells_online: "yes" }));
    expect(result.tier).toBe("not_a_fit"); // score too low
    expect(result.needsReview).toBe(false);
  });

  it("gates themselves give no points", () => {
    const result = computeQualification(input({ ...GATES_YES }));
    expect(pointsOf(result, "us_based")).toBe(0);
    expect(pointsOf(result, "sells_online")).toBe(0);
    // The only points here are the 10 for "size unknown"; passing both gates adds nothing.
    expect(result.score).toBe(10);
  });
});

describe("points", () => {
  it("gives the weights from the rubric", () => {
    const result = computeQualification(
      input({ ...GATES_YES, sells_direct_online: "yes", amazon_or_wholesale: "yes", size_fits: "yes", hiring_finance_ops: "yes" }, { contact: CONTACT }),
    );
    expect(pointsOf(result, "sells_direct_online")).toBe(15);
    expect(pointsOf(result, "amazon_or_wholesale")).toBe(5);
    expect(pointsOf(result, "size_fits")).toBe(25);
    expect(pointsOf(result, "hiring_finance_ops")).toBe(20);
    expect(pointsOf(result, "contact_found")).toBe(15);
    expect(result.score).toBe(80);
  });

  it("size: unknown gives 10, outside the range gives 0", () => {
    expect(pointsOf(computeQualification(input({ size_fits: "unknown" })), "size_fits")).toBe(10);
    expect(pointsOf(computeQualification(input({ size_fits: "no" })), "size_fits")).toBe(0);
    expect(pointsOf(computeQualification(input({ size_fits: "yes" })), "size_fits")).toBe(25);
  });

  it("caps the why-now signals at 40 (20 + 15 + 15 = 50 counts as 40)", () => {
    const all = input({ ...GATES_YES, hiring_finance_ops: "yes", recent_funding: "yes", new_channel: "yes" });
    const result = computeQualification(all);
    // 40 (capped why-now) + 10 (size unknown) = 50
    expect(result.score).toBe(50);
    expect(sumPoints(result.criteria)).toMatchObject({ whyNowRaw: 50, whyNowCounted: 40, capApplied: true });
  });

  it("does not cap two signals (20 + 15 = 35)", () => {
    const result = computeQualification(input({ hiring_finance_ops: "yes", recent_funding: "yes" }));
    expect(sumPoints(result.criteria)).toMatchObject({ whyNowRaw: 35, whyNowCounted: 35, capApplied: false });
  });

  it("the highest possible score is exactly 100", () => {
    const result = computeQualification(
      input(
        { ...GATES_YES, sells_direct_online: "yes", amazon_or_wholesale: "yes", size_fits: "yes", hiring_finance_ops: "yes", recent_funding: "yes", new_channel: "yes" },
        { contact: CONTACT },
      ),
    );
    expect(result.score).toBe(100);
    expect(result.tier).toBe("strong");
  });

  it("a contact found by code gives 15 points and cites its evidence", () => {
    const result = computeQualification(input({}, { contact: CONTACT }));
    const contact = result.criteria.find((item) => item.criterion === "contact_found");
    expect(contact).toMatchObject({ verdict: "yes", points: 15, evidenceIds: [9] });
    expect(contact?.reason).toBe("Maria Alvarez is named as Founder.");
  });

  it("no contact means unknown and 0 points", () => {
    const contact = computeQualification(input({})).criteria.find((item) => item.criterion === "contact_found");
    expect(contact).toMatchObject({ verdict: "unknown", points: 0, evidenceIds: [] });
  });
});

describe("tiers", () => {
  it("tierForScore: the exact edges are 70, 50 and 30", () => {
    expect(tierForScore(100)).toBe("strong");
    expect(tierForScore(70)).toBe("strong");
    expect(tierForScore(69)).toBe("good");
    expect(tierForScore(50)).toBe("good");
    expect(tierForScore(49)).toBe("weak");
    expect(tierForScore(30)).toBe("weak");
    expect(tierForScore(29)).toBe("not_a_fit");
    expect(tierForScore(0)).toBe("not_a_fit");
  });

  // Every weight is a multiple of 5, so real scores move in steps of 5. These are exact combinations
  // (gates confirmed in all of them) that land on each side of each edge.
  const tierCases: { name: string; verdicts: Verdicts; score: number; tier: string }[] = [
    {
      name: "size unknown 10 + why-now capped 40 + direct 15 + marketplace 5",
      verdicts: { size_fits: "unknown", hiring_finance_ops: "yes", recent_funding: "yes", new_channel: "yes", sells_direct_online: "yes", amazon_or_wholesale: "yes" },
      score: 70,
      tier: "strong",
    },
    {
      name: "size 25 + hiring 20 + direct 15 + marketplace 5",
      verdicts: { size_fits: "yes", hiring_finance_ops: "yes", sells_direct_online: "yes", amazon_or_wholesale: "yes" },
      score: 65,
      tier: "good",
    },
    {
      name: "size 25 + hiring 20 + marketplace 5",
      verdicts: { size_fits: "yes", hiring_finance_ops: "yes", amazon_or_wholesale: "yes" },
      score: 50,
      tier: "good",
    },
    { name: "size 25 + hiring 20", verdicts: { size_fits: "yes", hiring_finance_ops: "yes" }, score: 45, tier: "weak" },
    { name: "size 25 + marketplace 5", verdicts: { size_fits: "yes", amazon_or_wholesale: "yes" }, score: 30, tier: "weak" },
    { name: "size 25 only", verdicts: { size_fits: "yes" }, score: 25, tier: "not_a_fit" },
  ];

  for (const { name, verdicts, score, tier } of tierCases) {
    it(`${name} = ${score} → ${tier}`, () => {
      const result = computeQualification(input({ ...GATES_YES, ...verdicts }));
      expect({ score: result.score, tier: result.tier }).toEqual({ score, tier });
    });
  }
});

describe("evidence rules", () => {
  it("turns a yes with no evidence into unknown with no points", () => {
    const judgments = judge({ ...GATES_YES, hiring_finance_ops: "yes" }).map((item) =>
      item.criterion === "hiring_finance_ops" ? { ...item, evidenceIds: [] } : item,
    );
    const result = computeQualification({ ...input({}), judgments });
    const hiring = result.criteria.find((item) => item.criterion === "hiring_finance_ops");
    expect(hiring).toMatchObject({ verdict: "unknown", points: 0, evidenceIds: [] });
  });

  it("drops evidence IDs that are not this company's verified evidence", () => {
    const judgments = judge({ ...GATES_YES, recent_funding: "yes" }).map((item) =>
      item.criterion === "recent_funding" ? { ...item, evidenceIds: [999, 7] } : item,
    );
    const result = computeQualification({ ...input({}), judgments });
    const funding = result.criteria.find((item) => item.criterion === "recent_funding");
    expect(funding?.evidenceIds).toEqual([7]);
    expect(funding?.points).toBe(15);
  });

  it("an answer that cites only unknown evidence IDs is not an answer", () => {
    const judgments = judge({ ...GATES_YES, recent_funding: "yes" }).map((item) =>
      item.criterion === "recent_funding" ? { ...item, evidenceIds: [999, 1000] } : item,
    );
    const result = computeQualification({ ...input({}), judgments });
    const funding = result.criteria.find((item) => item.criterion === "recent_funding");
    expect(funding).toMatchObject({ verdict: "unknown", points: 0 });
  });

  it("a gate that says no without evidence becomes unknown (needs review), not Not a fit", () => {
    const judgments = judge({ us_based: "no", sells_online: "yes", hiring_finance_ops: "yes", sells_direct_online: "yes" }).map((item) =>
      item.criterion === "us_based" ? { ...item, evidenceIds: [] } : item,
    );
    const result = computeQualification({ ...input({}), judgments, contact: CONTACT });
    expect(result.criteria.find((item) => item.criterion === "us_based")?.verdict).toBe("unknown");
    expect(result.tier).not.toBe("not_a_fit");
    expect(result.needsReview).toBe(true);
  });

  it("fills in unknown for a criterion the model forgot", () => {
    const judgments = judge({ ...GATES_YES }).filter((item) => item.criterion !== "new_channel");
    const result = computeQualification({ ...input({}), judgments });
    expect(result.criteria.find((item) => item.criterion === "new_channel")).toMatchObject({
      verdict: "unknown",
      points: 0,
      reason: "The assistant gave no answer to this question.",
    });
  });

  it("uses only the first answer when the model repeats a criterion", () => {
    const judgments = [...judge({ recent_funding: "yes" }), ...judge({ recent_funding: "no" })];
    const result = computeQualification({ ...input({}), judgments });
    expect(result.criteria.find((item) => item.criterion === "recent_funding")?.verdict).toBe("yes");
  });

  it("always returns the nine criteria in a fixed order", () => {
    const result = computeQualification(input({}));
    expect(result.criteria.map((item) => item.criterion)).toEqual([
      "us_based", "sells_online", "sells_direct_online", "amazon_or_wholesale", "size_fits",
      "hiring_finance_ops", "recent_funding", "new_channel", "contact_found",
    ]);
  });
});

describe("Shopify check", () => {
  it("forces sells online and sells direct to yes, citing the automatic check", () => {
    const result = computeQualification(
      input({ sells_online: "unknown", sells_direct_online: "no" }, { shopifyEvidenceId: 8 }),
    );
    for (const key of ["sells_online", "sells_direct_online"]) {
      expect(result.criteria.find((item) => item.criterion === key)).toMatchObject({
        verdict: "yes",
        evidenceIds: [8],
        reason: "The online store runs on Shopify (checked automatically).",
      });
    }
    expect(pointsOf(result, "sells_direct_online")).toBe(15);
  });

  it("leaves the model's answer alone when there was no Shopify check result", () => {
    const result = computeQualification(input({ sells_online: "unknown" }));
    expect(result.criteria.find((item) => item.criterion === "sells_online")?.verdict).toBe("unknown");
  });
});

describe("isQualified", () => {
  it("is true for Strong or Good fit, whether or not a gate still needs a check", () => {
    expect(isQualified("strong")).toBe(true);
    expect(isQualified("good")).toBe(true);
    expect(isQualified("weak")).toBe(false);
    expect(isQualified("not_a_fit")).toBe(false);
  });

  it("is false for a lead with a FAILED gate, however high its score", () => {
    const result = computeQualification(
      input(
        { ...GATES_YES, us_based: "no", sells_direct_online: "yes", size_fits: "yes", hiring_finance_ops: "yes", recent_funding: "yes" },
        { contact: CONTACT },
      ),
    );
    expect(result.score).toBeGreaterThanOrEqual(70);
    expect(isQualified(result.tier)).toBe(false);
  });

  it("is true for a good score with an UNKNOWN location (the 'Check location' case)", () => {
    const result = computeQualification(
      input({ us_based: "unknown", sells_online: "yes", sells_direct_online: "yes", size_fits: "yes", hiring_finance_ops: "yes" }, { contact: CONTACT }),
    );
    expect(result.needsReview).toBe(true);
    expect(isQualified(result.tier)).toBe(true);
  });
});

describe("size (decided by code)", () => {
  it("a company that is clearly too big is Not a fit, whatever else scores, and the summary says why", () => {
    // The ButcherBox case: Shopify store, retail launch, founder named, and far too big.
    const result = computeQualification(
      input(
        { ...GATES_YES, sells_direct_online: "yes", amazon_or_wholesale: "yes", new_channel: "yes", hiring_finance_ops: "yes", size_fits: "no" },
        { contact: CONTACT },
      ),
    );
    expect(result.score).toBeGreaterThanOrEqual(70); // the points are still shown
    expect(result.tier).toBe("not_a_fit");
    expect(isQualified(result.tier)).toBe(false);
    expect(result.needsReview).toBe(false);
    expect(result.summary).toBe(`Not a fit: too big for Ledgerwise, ${TOO_BIG}.`);
    expect(result.criteria.find((item) => item.criterion === "size_fits")).toMatchObject({ verdict: "no", points: 0, evidenceIds: [10] });
  });

  it("names every reason when a gate fails too", () => {
    const result = computeQualification(input({ us_based: "no", sells_online: "yes", size_fits: "no" }));
    expect(result.summary).toBe(`Not a fit: does not appear to be based in the US and too big for Ledgerwise, ${TOO_BIG}.`);
  });

  it("a company that is clearly too small is Not a fit too, and the summary says why", () => {
    const TOO_SMALL = "about $342,220 in yearly revenue (estimate from prospeo.io)";
    const result = computeQualification({
      ...input({ ...GATES_YES, sells_direct_online: "yes", amazon_or_wholesale: "yes", new_channel: "yes", size_fits: "no" }, { contact: CONTACT }),
      size: { verdict: "no", reason: `Too small for Ledgerwise: ${TOO_SMALL}.`, evidenceIds: [10], tooBigBecause: null, tooSmallBecause: TOO_SMALL },
    });
    expect(result.tier).toBe("not_a_fit");
    expect(isQualified(result.tier)).toBe(false);
    expect(result.needsReview).toBe(false);
    expect(result.summary).toBe(`Not a fit: too small for Ledgerwise, ${TOO_SMALL}.`);
    expect(result.criteria.find((item) => item.criterion === "size_fits")).toMatchObject({ verdict: "no", points: 0, evidenceIds: [10] });
  });

  it("an unknown size earns 10 points and raises no warning", () => {
    const result = computeQualification(input({ ...GATES_YES, sells_direct_online: "yes", hiring_finance_ops: "yes" }, { contact: CONTACT }));
    expect(pointsOf(result, "size_fits")).toBe(10);
    expect(result.needsReview).toBe(false);
    expect(result.tier).toBe("good"); // 15 + 10 + 20 + 15 = 60
  });

  it("'too big' without verified evidence behind it is not an answer: unknown, not a rejection", () => {
    const result = computeQualification({
      ...input({ ...GATES_YES, sells_direct_online: "yes", hiring_finance_ops: "yes" }, { contact: CONTACT }),
      size: { verdict: "no", reason: "Too big.", evidenceIds: [999], tooBigBecause: TOO_BIG },
    });
    expect(result.criteria.find((item) => item.criterion === "size_fits")).toMatchObject({ verdict: "unknown", points: 10 });
    expect(result.tier).toBe("good");
  });
});

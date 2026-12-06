import "server-only";
import { z } from "zod";
import { generateStructured } from "@/lib/ai/generate";
import { untrustedBlock } from "@/lib/ai/untrusted";
import { CRITERIA, LLM_CRITERIA } from "./rubric";
import type { LlmJudgment } from "./score";

// The model judges each criterion from VERIFIED evidence only, and cites the evidence it used.
// It never gives a score: score.ts does that, and also throws away any citation that is not
// this company's verified evidence.

export type EvidenceForJudge = {
  id: number;
  category: string;
  fact: string;
  quote: string;
  sourceUrl: string;
  publishedAt: Date | null;
};

const judgmentsSchema = z.object({
  judgments: z.array(
    z.object({
      criterion: z.enum(LLM_CRITERIA),
      verdict: z.enum(["yes", "no", "unknown"]),
      reason: z.string().describe("One short plain-English sentence for a salesperson. No evidence numbers."),
      evidenceIds: z.array(z.number().int()).describe("Numbers of the evidence items that prove the verdict"),
    }),
  ),
});

function instructions(today: string): string {
  const questions = LLM_CRITERIA.map((key) => `- ${key}: ${CRITERIA[key].question}`).join("\n");
  return `You qualify a company as a prospect for a US bookkeeping firm. Today is ${today}.

Answer every question below with "yes", "no" or "unknown", using ONLY the numbered evidence items. Do not use anything you know from elsewhere.
- "yes" or "no" must list the numbers of the evidence items that prove it.
- If the evidence does not answer the question, the answer is "unknown". Missing evidence is never a "no".
- reason: one short, plain-English sentence a salesperson understands. Do not mention evidence numbers.

Questions:
${questions}`;
}

function evidenceLine(item: EvidenceForJudge): string {
  const date = item.publishedAt ? ` (page published ${item.publishedAt.toISOString().slice(0, 10)})` : "";
  return `[${item.id}] ${item.category}: ${item.fact}\n    quote: "${item.quote}"\n    source: ${item.sourceUrl}${date}`;
}

export async function judgeCompany(
  company: { id: number; name: string; domain: string },
  evidence: EvidenceForJudge[],
  today = new Date(),
): Promise<LlmJudgment[]> {
  const list = evidence.length > 0 ? evidence.map(evidenceLine).join("\n") : "(no verified evidence)";
  const answer = await generateStructured({
    purpose: "qualify_company",
    schema: judgmentsSchema,
    instructions: instructions(today.toISOString().slice(0, 10)),
    // Facts and quotes come from web pages, so they stay inside an untrusted block.
    prompt: `Company: ${company.name} (${company.domain})\n\nVerified evidence:\n${untrustedBlock({ id: "evidence" }, list)}`,
    companyId: company.id,
  });
  return answer.judgments;
}

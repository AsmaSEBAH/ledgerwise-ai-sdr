import "server-only";
import { and, eq, isNotNull } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { contacts, evidence, qualifications, sourcePages } from "@/lib/db/schema";
import { withdrawOutreach } from "@/lib/email/withdraw";
import { roleMatches, rolePriority } from "@/lib/research/people";
import { judgeCompany } from "./judge";
import { afterWhat, notAFitWhy } from "./not-a-fit";
import { LLM_CRITERIA } from "./rubric";
import { computeQualification, type LlmJudgment, type QualificationResult } from "./score";
import { decideSize, type SizeDecision } from "./size";

/** Size is decided by code: only size facts whose number code found in the quote are used. */
function sizeOf(verified: { id: number; category: string; sourceUrl: string; sizeDetail: SizeDetailOrNull }[]): SizeDecision {
  return decideSize(
    verified
      .filter((item) => item.category === "size" && item.sizeDetail !== null)
      .map((item) => ({ ...item.sizeDetail!, evidenceId: item.id, sourceUrl: item.sourceUrl })),
  );
}

type SizeDetailOrNull = (typeof evidence.$inferSelect)["sizeDetail"];
type Company = { id: number; name: string; domain: string };
type VerifiedRow = Awaited<ReturnType<typeof loadVerified>>[number];

export type QualifyOptions = {
  /**
   * What triggered this qualification, in plain words ("the size check", "new research"). Used only
   * if the company turns out to be Not a fit: the reason written on its cancelled drafts and closed
   * conversations says "... after <this>".
   */
  after?: string;
};

function loadVerified(companyId: number) {
  return getDb()
    .select({
      id: evidence.id,
      category: evidence.category,
      fact: evidence.fact,
      quote: evidence.quote,
      sourceUrl: evidence.sourceUrl,
      sizeDetail: evidence.sizeDetail,
      publishedAt: sourcePages.publishedAt,
    })
    .from(evidence)
    .leftJoin(sourcePages, eq(sourcePages.url, evidence.sourceUrl))
    .where(and(eq(evidence.companyId, companyId), eq(evidence.verified, true)));
}

async function bestContact(companyId: number) {
  const people = await getDb()
    .select({ name: contacts.name, role: contacts.title, evidenceId: contacts.evidenceId })
    .from(contacts)
    .innerJoin(evidence, eq(evidence.id, contacts.evidenceId))
    .where(and(eq(contacts.companyId, companyId), isNotNull(contacts.evidenceId), eq(evidence.verified, true)));

  // The best contact: a decision maker whose name and role come from a verified quote.
  return (
    people
      .filter((person) => person.role && roleMatches(person.role))
      .sort((a, b) => rolePriority(a.role!) - rolePriority(b.role!))
      .map((person) => ({ name: person.name, role: person.role!, evidenceId: person.evidenceId! }))[0] ?? null
  );
}

/** Scores, saves, and withdraws outreach when the result is Not a fit. Shared by both entry points. */
async function qualifyWith(
  company: Company,
  options: QualifyOptions,
  judgments: (verified: VerifiedRow[]) => Promise<LlmJudgment[]>,
): Promise<QualificationResult> {
  const db = getDb();
  const verified = await loadVerified(company.id);
  const shopify = verified.find((item) => item.category === "platform");
  const result = computeQualification({
    judgments: await judgments(verified),
    verifiedEvidenceIds: verified.map((item) => item.id),
    contact: await bestContact(company.id),
    shopifyEvidenceId: shopify?.id ?? null,
    size: sizeOf(verified),
  });

  const values = {
    score: result.score,
    tier: result.tier,
    needsReview: result.needsReview,
    criteria: result.criteria,
    summary: result.summary,
  };
  await db
    .insert(qualifications)
    .values({ companyId: company.id, ...values })
    .onConflictDoUpdate({ target: qualifications.companyId, set: values });

  // A lead that is Not a fit gets nothing more: waiting drafts are cancelled, open conversations closed.
  if (result.tier === "not_a_fit") {
    await withdrawOutreach(company.id, notAFitWhy(result.criteria), options.after ?? afterWhat(result.criteria));
  }
  return result;
}

/**
 * Qualifies one company from its VERIFIED evidence and saves the result.
 * Unverified (rejected) evidence is never read here.
 */
export async function qualifyCompany(company: Company, options: QualifyOptions = {}): Promise<QualificationResult> {
  return qualifyWith(company, options, (verified) => judgeCompany(company, verified));
}

const SOURCE_REMOVED = "A source for this answer was removed (it was about a different business), so it counts as not confirmed.";

/**
 * Qualifies again WITHOUT asking the model: the answers it gave before are kept, the parts decided by
 * code (size, contact, Shopify) are recomputed, and any answer that cited a fact that is no longer
 * verified becomes "not confirmed". It can only take claims away, never add one. Used after facts
 * were removed (the same-business check) or rewritten (ranges). Null when the company has no
 * saved qualification.
 */
export async function requalifyFromSaved(company: Company, options: QualifyOptions = {}): Promise<QualificationResult | null> {
  const [saved] = await getDb().select({ criteria: qualifications.criteria }).from(qualifications).where(eq(qualifications.companyId, company.id)).limit(1);
  if (!saved) return null;

  return qualifyWith(company, options, async (verified) => {
    const stillVerified = new Set(verified.map((item) => item.id));
    return saved.criteria
      .filter((item): item is typeof item & { criterion: (typeof LLM_CRITERIA)[number] } => (LLM_CRITERIA as readonly string[]).includes(item.criterion))
      .map((item) => {
        const lostASource = item.evidenceIds.some((id) => !stillVerified.has(id));
        return lostASource
          ? { criterion: item.criterion, verdict: "unknown" as const, reason: SOURCE_REMOVED, evidenceIds: [] }
          : { criterion: item.criterion, verdict: item.verdict, reason: item.reason, evidenceIds: item.evidenceIds };
      });
  });
}

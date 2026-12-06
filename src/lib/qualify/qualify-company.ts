import "server-only";
import { and, eq, isNotNull } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { contacts, evidence, qualifications, sourcePages } from "@/lib/db/schema";
import { roleMatches, rolePriority } from "@/lib/research/people";
import { judgeCompany } from "./judge";
import { computeQualification, type QualificationResult } from "./score";

/**
 * Qualifies one company from its VERIFIED evidence and saves the result.
 * Unverified (rejected) evidence is never read here.
 */
export async function qualifyCompany(company: { id: number; name: string; domain: string }): Promise<QualificationResult> {
  const db = getDb();

  const verified = await db
    .select({
      id: evidence.id,
      category: evidence.category,
      fact: evidence.fact,
      quote: evidence.quote,
      sourceUrl: evidence.sourceUrl,
      publishedAt: sourcePages.publishedAt,
    })
    .from(evidence)
    .leftJoin(sourcePages, eq(sourcePages.url, evidence.sourceUrl))
    .where(and(eq(evidence.companyId, company.id), eq(evidence.verified, true)));

  const people = await db
    .select({ name: contacts.name, role: contacts.title, evidenceId: contacts.evidenceId })
    .from(contacts)
    .innerJoin(evidence, eq(evidence.id, contacts.evidenceId))
    .where(and(eq(contacts.companyId, company.id), isNotNull(contacts.evidenceId), eq(evidence.verified, true)));

  // The best contact: a decision maker whose name and role come from a verified quote.
  const contact =
    people
      .filter((person) => person.role && roleMatches(person.role))
      .sort((a, b) => rolePriority(a.role!) - rolePriority(b.role!))
      .map((person) => ({ name: person.name, role: person.role!, evidenceId: person.evidenceId! }))[0] ?? null;

  const shopify = verified.find((item) => item.category === "platform");
  const judgments = await judgeCompany(company, verified);
  const result = computeQualification({
    judgments,
    verifiedEvidenceIds: verified.map((item) => item.id),
    contact,
    shopifyEvidenceId: shopify?.id ?? null,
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
  return result;
}

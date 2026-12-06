import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { generateStructured } from "@/lib/ai/generate";
import { getDb } from "@/lib/db";
import { companies, contacts, emails, evidence, qualifications, sourcePages, suppressions } from "@/lib/db/schema";
import { sandboxAddress } from "@/lib/email/addresses";
import { findSuppression } from "@/lib/email/suppression";
import { logEvent } from "@/lib/events";
import { loadKb } from "@/lib/kb";
import { companiesWithNamedContact } from "@/lib/leads/contacts";
import { readyForOutreach } from "@/lib/leads/definitions";
import { isQualified } from "@/lib/qualify/score";
import { rolePriority } from "@/lib/research/people";
import { firstNameOf } from "./compose";
import { evidenceTextOf } from "./dates";
import { buildDraftPrompt, DRAFT_INSTRUCTIONS, selectEvidence, type EvidenceForPrompt } from "./prompt";
import { produceDraft } from "./produce";
import { specificEvidenceIds, whyNowEvidenceIds } from "./specific";

const draftSchema = z.object({
  subject: z.string(),
  body: z.string(),
  evidenceIds: z.array(z.number().int()),
});

export type DraftOutcome =
  | { status: "pending_review"; emailId: number }
  | { status: "needs_human"; emailId: number; reason: string }
  | { status: "skipped"; reason: string };

/** Statuses of a first email that still count: the lead already has a draft or an email. */
const LIVE_STATUSES = ["pending_review", "needs_human", "approved", "sent"] as const;

/**
 * Leads that are ready for outreach (Strong or Good fit, with a named contact) and have no first
 * email yet: the ones `npm run draft` writes for, best score first.
 */
export async function companiesNeedingDraft(): Promise<{ id: number; name: string }[]> {
  const db = getDb();
  const rows = await db
    .select({ id: companies.id, name: companies.name, tier: qualifications.tier, score: qualifications.score })
    .from(companies)
    .innerJoin(qualifications, eq(qualifications.companyId, companies.id))
    .where(eq(companies.researchStatus, "done"))
    .orderBy(desc(qualifications.score), companies.name);

  const drafted = await db
    .select({ companyId: contacts.companyId })
    .from(emails)
    .innerJoin(contacts, eq(contacts.id, emails.contactId))
    .where(eq(emails.kind, "first_email"));
  const done = new Set(drafted.map((row) => row.companyId));
  const withContact = await companiesWithNamedContact();
  return rows.filter((row) => readyForOutreach(row.tier, withContact.has(row.id)) && !done.has(row.id));
}

/** The best contact backed by a verified quote, or null. */
async function bestVerifiedContact(companyId: number) {
  const rows = await getDb()
    .select({ id: contacts.id, name: contacts.name, title: contacts.title, email: contacts.email })
    .from(contacts)
    .innerJoin(evidence, eq(evidence.id, contacts.evidenceId))
    .where(and(eq(contacts.companyId, companyId), eq(evidence.verified, true)));
  return rows.sort((a, b) => rolePriority(a.title ?? "") - rolePriority(b.title ?? ""))[0] ?? null;
}

/**
 * Writes the first email for one lead that is ready for outreach and saves it for review.
 * Only verified evidence goes to the model; code checks the draft before a person ever sees it.
 * It needs a named contact (someone to write to) and a specific fact about the company; a reason
 * to write now is NOT required (see specific.ts).
 */
export async function draftFirstEmail(companyId: number, options: { force?: boolean; deadlineAt?: number } = {}): Promise<DraftOutcome> {
  const db = getDb();
  const [company] = await db.select().from(companies).where(eq(companies.id, companyId)).limit(1);
  if (!company || company.researchStatus !== "done") return { status: "skipped", reason: "This company has not been researched yet." };

  const [qualification] = await db.select().from(qualifications).where(eq(qualifications.companyId, companyId)).limit(1);
  if (!qualification || !isQualified(qualification.tier)) {
    return { status: "skipped", reason: "Only qualified leads (Strong or Good fit) get an email." };
  }

  const existing = await db
    .select({ status: emails.status })
    .from(emails)
    .innerJoin(contacts, eq(contacts.id, emails.contactId))
    .where(and(eq(contacts.companyId, companyId), eq(emails.kind, "first_email")));
  if (existing.length > 0 && !options.force) return { status: "skipped", reason: "This lead already has an email." };
  if (existing.some((row) => (LIVE_STATUSES as readonly string[]).includes(row.status))) {
    return { status: "skipped", reason: "This lead already has an email waiting or sent." };
  }

  // Nobody to write to: no email. (It used to go to a generic "team" address; the rule is now a named contact.)
  const contact = await bestVerifiedContact(companyId);
  if (!contact) return { status: "skipped", reason: "No decision maker is named for this company yet, so there is nobody to write to." };
  const toEmail = sandboxAddress(contact, company.domain);

  // Never write to someone who asked us to stop.
  const stopped = findSuppression(await db.select({ kind: suppressions.kind, value: suppressions.value }).from(suppressions), toEmail, company.domain);
  if (stopped) return { status: "skipped", reason: "This contact or company asked us to stop, so no email is written." };

  const evidenceRows = await db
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
    .where(and(eq(evidence.companyId, companyId), eq(evidence.verified, true)));
  if (evidenceRows.length === 0) return { status: "skipped", reason: "There are no verified facts to write from." };

  // A confirmed reason to write now (hiring, funding, new channel) is used when there is one. Either
  // way the email must rest on a specific fact: what the company sells, or where it sells.
  const whyNowIds = whyNowEvidenceIds(evidenceRows, qualification.criteria);
  const specificIds = specificEvidenceIds(evidenceRows, qualification.criteria);
  if (specificIds.length === 0) {
    return { status: "skipped", reason: "There is no specific fact about what the company sells or where it sells, so there is nothing concrete to write from." };
  }

  const kb = loadKb();
  const selected: EvidenceForPrompt[] = selectEvidence(evidenceRows, whyNowIds);
  const today = new Date().toISOString().slice(0, 10);

  const produced = await produceDraft({
    firstName: firstNameOf(contact.name),
    context: {
      company: { name: company.name, domain: company.domain },
      // The model sees `selected`, but any verified fact of this company is a valid citation.
      verifiedEvidenceIds: evidenceRows.map((row) => row.id),
      specificEvidenceIds: specificIds,
      evidenceText: new Map(evidenceRows.map((row) => [row.id, evidenceTextOf(row)])),
    },
    write: (problems) =>
      generateStructured({
        purpose: "write_first_email",
        schema: draftSchema,
        instructions: DRAFT_INSTRUCTIONS,
        prompt: buildDraftPrompt({
          companyName: company.name,
          domain: company.domain,
          contact: { name: contact.name, role: contact.title },
          evidence: selected,
          whyNowIds,
          knowledgeBase: kb.raw,
          today,
          problemsToFix: problems,
        }),
        size: "short",
        temperature: 0.4, // a little variety so two emails do not read the same
        companyId,
        deadlineAt: options.deadlineAt,
      }),
  });

  const [row] = await db
    .insert(emails)
    .values({
      contactId: contact.id,
      kind: "first_email",
      status: produced.ok ? "pending_review" : "needs_human",
      toEmail,
      subject: produced.subject || `${company.name} and Ledgerwise`,
      body: produced.body,
      evidenceIds: produced.evidenceIds,
      checks: produced.checks,
    })
    .returning({ id: emails.id });

  if (produced.ok) {
    await logEvent({
      actor: "agent",
      action: "email.drafted",
      reason: `Wrote a first email to ${contact.name} at ${company.name} using ${produced.evidenceIds.length} verified fact${produced.evidenceIds.length === 1 ? "" : "s"}. All checks passed${produced.attempts > 1 ? " on the second try" : ""}.`,
      companyId,
      contactId: contact.id,
      emailId: row.id,
    });
    return { status: "pending_review", emailId: row.id };
  }

  const reason = produced.checks.filter((check) => !check.passed).map((check) => check.detail ?? check.check).join(" ");
  await logEvent({
    actor: "agent",
    action: "email.needs_human",
    reason: `The draft for ${company.name} failed the checks twice, so a person must decide. ${reason}`,
    companyId,
    contactId: contact.id,
    emailId: row.id,
  });
  return { status: "needs_human", emailId: row.id, reason };
}

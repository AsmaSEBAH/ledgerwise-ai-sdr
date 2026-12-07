import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { companies, contacts, emails, evidence, qualifications, sourcePages, type CheckResult } from "@/lib/db/schema";
import { SENDER_EMAIL } from "@/lib/email/addresses";
import { dbSendStore } from "@/lib/email/db-store";
import { SandboxSender } from "@/lib/email/sandbox-sender";
import { sendEmail, SendRefusedError } from "@/lib/email/send";
import { logEvent } from "@/lib/events";
import { withSourceDate } from "@/lib/source-date";
import { evidenceTextOf } from "./dates";
import { specificEvidenceIds } from "./specific";
import { emailUse } from "./usable";
import { failedChecks, problemsText, validateFirstEmail } from "./validators";

// What a person does with a draft: save an edit, approve & send, or reject. Every step re-runs the
// checks on the text as it is NOW, so a person cannot approve a draft with a price in it either.

export type ReviewResult = { ok: boolean; message: string };

const REVIEWABLE = ["pending_review", "needs_human"] as const;

async function loadEmail(emailId: number) {
  const [row] = await getDb()
    .select({
      email: emails,
      contact: { id: contacts.id, name: contacts.name },
      company: { id: companies.id, name: companies.name, domain: companies.domain },
    })
    .from(emails)
    .innerJoin(contacts, eq(contacts.id, emails.contactId))
    .innerJoin(companies, eq(companies.id, contacts.companyId))
    .where(eq(emails.id, emailId))
    .limit(1);
  return row ?? null;
}

async function checksFor(
  row: NonNullable<Awaited<ReturnType<typeof loadEmail>>>,
  subject: string,
  body: string,
): Promise<CheckResult[]> {
  const db = getDb();
  const verified = (
    await db
      .select({ id: evidence.id, category: evidence.category, fact: evidence.fact, quote: evidence.quote, sourceUrl: evidence.sourceUrl, publishedAt: sourcePages.publishedAt })
      .from(evidence)
      .leftJoin(sourcePages, eq(sourcePages.url, evidence.sourceUrl))
      .where(and(eq(evidence.companyId, row.company.id), eq(evidence.verified, true)))
  ).map(withSourceDate); // the same dates the draft was written with (source-date.ts)
  // The same rule as for the model: an email may only rest on facts an email may use (usable.ts).
  const now = new Date();
  const usable = verified.filter((item) => emailUse(item, row.company.domain, now).usable);
  const [qualification] = await db.select({ criteria: qualifications.criteria }).from(qualifications).where(eq(qualifications.companyId, row.company.id)).limit(1);
  return validateFirstEmail(
    { subject, body, evidenceIds: row.email.evidenceIds },
    {
      company: row.company,
      verifiedEvidenceIds: usable.map((item) => item.id),
      specificEvidenceIds: specificEvidenceIds(usable, qualification?.criteria ?? [], row.company),
      evidenceText: new Map(usable.map((item) => [item.id, evidenceTextOf(item)])),
      checkNumbers: false, // a person is responsible for the words they edit
    },
  );
}

const clean = (text: string) => text.replace(/\r\n/g, "\n").trim();

/** Saves the edited subject and body. Saving is allowed even when a check fails: the checks are shown. */
export async function saveEdit(emailId: number, userId: number, input: { subject: string; body: string }): Promise<ReviewResult> {
  const row = await loadEmail(emailId);
  if (!row || !(REVIEWABLE as readonly string[]).includes(row.email.status)) {
    return { ok: false, message: "This email was already handled, so it can no longer be edited." };
  }
  const subject = input.subject.replace(/\s+/g, " ").trim();
  const body = clean(input.body);
  if (!subject || !body) return { ok: false, message: "The subject and the email text cannot be empty." };

  const checks = await checksFor(row, subject, body);
  await getDb().update(emails).set({ subject, body, checks }).where(eq(emails.id, emailId));
  await logEvent({
    actor: "human",
    userId,
    action: "email.edited",
    reason: `A team member edited the email to ${row.contact.name} at ${row.company.name}.`,
    companyId: row.company.id,
    contactId: row.contact.id,
    emailId,
  });
  const problems = problemsText(checks);
  return problems
    ? { ok: true, message: `Saved. Before it can be sent: ${problems}` }
    : { ok: true, message: "Your edit is saved. All checks pass." };
}

/** Approve: re-check, then send through the sandbox. Nothing is sent unless every check passes. */
export async function approveAndSend(emailId: number, userId: number, input: { subject: string; body: string }): Promise<ReviewResult> {
  const row = await loadEmail(emailId);
  if (!row || !(REVIEWABLE as readonly string[]).includes(row.email.status)) {
    return { ok: false, message: "This email was already handled." };
  }
  const subject = input.subject.replace(/\s+/g, " ").trim();
  const body = clean(input.body);
  if (!subject || !body) return { ok: false, message: "The subject and the email text cannot be empty." };

  const checks = await checksFor(row, subject, body);
  await getDb().update(emails).set({ subject, body, checks }).where(eq(emails.id, emailId));
  if (failedChecks(checks).length > 0) {
    return { ok: false, message: `Not sent. ${problemsText(checks)}` };
  }

  try {
    const result = await sendEmail(
      {
        id: emailId,
        contactId: row.contact.id,
        threadId: row.email.threadId,
        toEmail: row.email.toEmail,
        subject,
        body,
        companyDomain: row.company.domain,
      },
      { store: dbSendStore, sender: new SandboxSender(), fromEmail: SENDER_EMAIL },
    );
    await getDb()
      .update(emails)
      .set({ reviewedByUserId: userId, reviewedAt: new Date() })
      .where(eq(emails.id, emailId));
    await logEvent({
      actor: "human",
      userId,
      action: "email.approved",
      reason: `A team member approved the first email to ${row.contact.name} at ${row.company.name}. Demo mode: it was stored, not delivered.`,
      companyId: row.company.id,
      contactId: row.contact.id,
      emailId,
      threadId: result.threadId,
    });
    return { ok: true, message: "Approved and sent (demo mode: stored, not delivered)." };
  } catch (error) {
    if (error instanceof SendRefusedError) {
      if (error.code === "suppressed") {
        await getDb().update(emails).set({ status: "cancelled", rejectReason: error.reason }).where(eq(emails.id, emailId));
      }
      await logEvent({
        actor: "system",
        action: `email.send_refused_${error.code}`,
        reason: error.reason,
        companyId: row.company.id,
        contactId: row.contact.id,
        emailId,
      });
      return { ok: false, message: error.reason };
    }
    throw error;
  }
}

export async function rejectEmail(emailId: number, userId: number, reason: string): Promise<ReviewResult> {
  const row = await loadEmail(emailId);
  if (!row || !(REVIEWABLE as readonly string[]).includes(row.email.status)) {
    return { ok: false, message: "This email was already handled." };
  }
  const why = reason.replace(/\s+/g, " ").trim().slice(0, 300);
  await getDb()
    .update(emails)
    .set({ status: "rejected", rejectReason: why || null, reviewedByUserId: userId, reviewedAt: new Date() })
    .where(and(eq(emails.id, emailId), inArray(emails.status, [...REVIEWABLE])));
  await logEvent({
    actor: "human",
    userId,
    action: "email.rejected",
    reason: `A team member rejected the first email to ${row.contact.name} at ${row.company.name}${why ? `: ${why}` : "."}`,
    companyId: row.company.id,
    contactId: row.contact.id,
    emailId,
  });
  return { ok: true, message: "Rejected." };
}

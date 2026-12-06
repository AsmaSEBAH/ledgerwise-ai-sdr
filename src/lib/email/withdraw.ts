import "server-only";
import { and, eq, inArray } from "drizzle-orm";
import { logEvent } from "@/lib/events";
import { getDb } from "@/lib/db";
import { contacts, emails, qualifications, threads } from "@/lib/db/schema";
import { afterWhat, cancelledReason, closedReason, notAFitWhy } from "@/lib/qualify/not-a-fit";

// When a lead drops to "Not a fit" (too big, outside the US, does not sell online, or a very low
// score), nothing more should go to it: the drafts waiting for a person are cancelled and the open
// conversations are closed, each with the reason. Nothing is deleted: sent emails and messages stay
// as they were, and every step is written to the audit log.

export type WithdrawOutcome = { cancelledEmails: number; closedThreads: number };

/** Drafts that could still go out. A sent email is history and stays as it is. */
const WAITING = ["pending_review", "needs_human", "approved"] as const;

/**
 * Cancels the waiting drafts of a company and closes its open conversations (open, or waiting for a
 * person, in agent or human mode). A conversation with a booked call is left alone: a person decides
 * what happens to a call that is already in the calendar. Safe to run twice.
 */
export async function withdrawOutreach(companyId: number, why: string, after: string): Promise<WithdrawOutcome> {
  const db = getDb();
  const contactIds = (await db.select({ id: contacts.id }).from(contacts).where(eq(contacts.companyId, companyId))).map((row) => row.id);
  if (contactIds.length === 0) return { cancelledEmails: 0, closedThreads: 0 };

  const cancelled = await db
    .update(emails)
    .set({ status: "cancelled" })
    .where(and(inArray(emails.contactId, contactIds), inArray(emails.status, [...WAITING])))
    .returning({ id: emails.id, contactId: emails.contactId, threadId: emails.threadId, kind: emails.kind });
  for (const email of cancelled) {
    await logEvent({
      actor: "agent",
      action: "email.cancelled",
      reason: cancelledReason(why, after),
      companyId,
      contactId: email.contactId,
      threadId: email.threadId,
      emailId: email.id,
      data: { kind: email.kind },
    });
  }

  const closing = await db
    .update(threads)
    .set({ status: "closed", statusReason: closedReason(why, after) })
    .where(and(inArray(threads.contactId, contactIds), inArray(threads.status, ["open", "needs_human"])))
    .returning({ id: threads.id, contactId: threads.contactId });
  for (const thread of closing) {
    await logEvent({
      actor: "agent",
      action: "thread.closed",
      reason: closedReason(why, after),
      companyId,
      contactId: thread.contactId,
      threadId: thread.id,
    });
  }
  return { cancelledEmails: cancelled.length, closedThreads: closing.length };
}

/**
 * Looks at every lead that is Not a fit and withdraws what is still open for it. This catches leads
 * that dropped before the rule existed (Little Spoon), and does nothing for the others.
 */
export async function withdrawFromAllNotAFit(): Promise<{ company: number; outcome: WithdrawOutcome }[]> {
  const rows = await getDb()
    .select({ companyId: qualifications.companyId, criteria: qualifications.criteria })
    .from(qualifications)
    .where(eq(qualifications.tier, "not_a_fit"));
  const results: { company: number; outcome: WithdrawOutcome }[] = [];
  for (const row of rows) {
    const outcome = await withdrawOutreach(row.companyId, notAFitWhy(row.criteria), afterWhat(row.criteria));
    if (outcome.cancelledEmails > 0 || outcome.closedThreads > 0) results.push({ company: row.companyId, outcome });
  }
  return results;
}

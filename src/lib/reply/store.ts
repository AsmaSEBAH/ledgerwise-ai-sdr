import "server-only";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { bookings, companies, contacts, emails, messages, suppressions, threads, type CheckResult } from "@/lib/db/schema";
import { SENDER_EMAIL, sandboxAddress } from "@/lib/email/addresses";
import { suppressionsFor } from "@/lib/email/suppression";
import { greetingName } from "@/lib/write/compose";

// Reads and writes for the reply agent. Each function does one small thing; handle.ts decides the order.

export type LoadedThread = {
  thread: typeof threads.$inferSelect;
  contact: { id: number; name: string };
  company: { id: number; name: string; domain: string };
  /** The address the prospect writes from (a demo address: nothing here reaches a real inbox). */
  prospectEmail: string;
  /** Name for "Hi Jane,"; null → "Hi there," (also for a company's generic team contact). */
  firstName: string | null;
};

export async function loadThread(threadId: number): Promise<LoadedThread | null> {
  const [row] = await getDb()
    .select({ thread: threads, contact: { id: contacts.id, name: contacts.name, email: contacts.email }, company: { id: companies.id, name: companies.name, domain: companies.domain } })
    .from(threads)
    .innerJoin(contacts, eq(contacts.id, threads.contactId))
    .innerJoin(companies, eq(companies.id, contacts.companyId))
    .where(eq(threads.id, threadId))
    .limit(1);
  if (!row) return null;
  const isTeamContact = row.contact.name === `${row.company.name} team`;
  return {
    thread: row.thread,
    contact: { id: row.contact.id, name: row.contact.name },
    company: row.company,
    prospectEmail: sandboxAddress(row.contact, row.company.domain),
    firstName: isTeamContact ? null : greetingName(row.contact.name),
  };
}

export const replySubject = (subject: string) => `Re: ${subject.replace(/^(?:re:\s*)+/i, "")}`;

export async function saveInboundMessage(loaded: LoadedThread, text: string, simulated: boolean): Promise<number> {
  const db = getDb();
  const [row] = await db
    .insert(messages)
    .values({
      threadId: loaded.thread.id,
      direction: "inbound",
      simulated,
      fromEmail: loaded.prospectEmail,
      toEmail: SENDER_EMAIL,
      subject: replySubject(loaded.thread.subject),
      body: text,
    })
    .returning({ id: messages.id });
  await db.update(threads).set({ lastMessageAt: new Date() }).where(eq(threads.id, loaded.thread.id));
  return row.id;
}

/** The last thing we sent in this conversation, so the model can read a short reply in context. */
export async function lastOutboundBody(threadId: number): Promise<string | null> {
  const [row] = await getDb()
    .select({ body: messages.body })
    .from(messages)
    .where(and(eq(messages.threadId, threadId), eq(messages.direction, "outbound")))
    .orderBy(desc(messages.id))
    .limit(1);
  return row?.body ?? null;
}

export async function setThread(threadId: number, values: Partial<Pick<typeof threads.$inferInsert, "status" | "statusReason" | "mode" | "offeredSlots">>): Promise<void> {
  await getDb().update(threads).set(values).where(eq(threads.id, threadId));
}

/** An outgoing reply, saved before it is sent: sendEmail() then marks it sent (or refuses it). */
export async function createReplyEmail(args: {
  loaded: LoadedThread;
  body: string;
  status: "approved" | "needs_human";
  checks: CheckResult[];
}): Promise<number> {
  const [row] = await getDb()
    .insert(emails)
    .values({
      contactId: args.loaded.contact.id,
      threadId: args.loaded.thread.id,
      kind: "reply",
      status: args.status,
      toEmail: args.loaded.prospectEmail,
      subject: replySubject(args.loaded.thread.subject),
      body: args.body,
      checks: args.checks,
    })
    .returning({ id: emails.id });
  return row.id;
}

/** Marks an email that will never be sent (a refused reply, or a suggestion a person replaced). */
export async function cancelEmail(emailId: number): Promise<void> {
  await getDb().update(emails).set({ status: "cancelled" }).where(eq(emails.id, emailId));
}

/** Suggested drafts waiting in a thread are out of date as soon as anything else is sent. */
export async function cancelSuggestions(threadId: number): Promise<void> {
  await getDb()
    .update(emails)
    .set({ status: "cancelled" })
    .where(and(eq(emails.threadId, threadId), eq(emails.kind, "reply"), eq(emails.status, "needs_human")));
}

/**
 * "Never contact again": suppress the address and the whole company, cancel every email still waiting
 * for any of the company's contacts, and close this thread as stopped.
 */
export async function recordStop(loaded: LoadedThread, messageId: number, why: string): Promise<{ cancelledEmails: number }> {
  const db = getDb();
  const rows = suppressionsFor(loaded.prospectEmail, loaded.company.domain).map((row) => ({ ...row, reason: why, sourceMessageId: messageId }));
  await db.insert(suppressions).values(rows).onConflictDoNothing();

  const contactIds = (await db.select({ id: contacts.id }).from(contacts).where(eq(contacts.companyId, loaded.company.id))).map((row) => row.id);
  const cancelled = await db
    .update(emails)
    .set({ status: "cancelled" })
    .where(and(inArray(emails.contactId, contactIds), inArray(emails.status, ["pending_review", "needs_human", "approved"])))
    .returning({ id: emails.id });

  await setThread(loaded.thread.id, { status: "stopped", statusReason: `They asked us to stop (${why}). Nobody will contact them again.` });
  return { cancelledEmails: cancelled.length };
}

export async function saveBooking(args: { loaded: LoadedThread; uid: string; startIso: string; endIso: string; attendeeEmail: string; meetingUrl: string | null }): Promise<void> {
  await getDb().insert(bookings).values({
    contactId: args.loaded.contact.id,
    threadId: args.loaded.thread.id,
    calBookingUid: args.uid,
    startAt: new Date(args.startIso),
    endAt: new Date(args.endIso),
    attendeeEmail: args.attendeeEmail,
    meetingUrl: args.meetingUrl,
  });
}

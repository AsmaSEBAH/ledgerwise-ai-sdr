import "server-only";
import { and, asc, count, desc, eq, gte, inArray } from "drizzle-orm";
import { requireSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { bookings, companies, contacts, emails, events, messages, threads } from "@/lib/db/schema";
import { conversationState, newestFirst, type ConversationState } from "./present";

// Everything the conversation pages, the Calls page and the Today page read.

export type ConversationRow = {
  id: number;
  companyId: number;
  companyName: string;
  contactName: string;
  subject: string;
  state: ConversationState;
  statusReason: string | null;
  lastMessageAt: Date | null;
  lastMessage: { direction: "inbound" | "outbound"; simulated: boolean; body: string } | null;
};

export async function listConversations(): Promise<ConversationRow[]> {
  await requireSession();
  const db = getDb();
  const rows = await db
    .select({ thread: threads, contact: { name: contacts.name }, company: { id: companies.id, name: companies.name } })
    .from(threads)
    .innerJoin(contacts, eq(contacts.id, threads.contactId))
    .innerJoin(companies, eq(companies.id, contacts.companyId));
  if (rows.length === 0) return [];

  // The newest message of each thread (message ids grow, so the highest id is the newest).
  const latest = new Map<number, { direction: "inbound" | "outbound"; simulated: boolean; body: string }>();
  const all = await db
    .select({ threadId: messages.threadId, direction: messages.direction, simulated: messages.simulated, body: messages.body })
    .from(messages)
    .where(inArray(messages.threadId, rows.map((row) => row.thread.id)))
    .orderBy(asc(messages.id));
  for (const message of all) latest.set(message.threadId, message);

  // Newest first. "What needs me?" is answered by the status filter and by the Today page, not by the order.
  return newestFirst(
    rows.map<ConversationRow>(({ thread, contact, company }) => ({
      id: thread.id,
      companyId: company.id,
      companyName: company.name,
      contactName: contact.name,
      subject: thread.subject,
      state: conversationState(thread.status, thread.mode),
      statusReason: thread.statusReason,
      lastMessageAt: thread.lastMessageAt,
      lastMessage: latest.get(thread.id) ?? null,
    })),
  );
}

export type ThreadMessage = {
  id: number;
  direction: "inbound" | "outbound";
  simulated: boolean;
  body: string;
  createdAt: Date;
  /** Who wrote an outgoing message. */
  author: "prospect" | "first_email" | "assistant" | "person";
};

export type ConversationDetail = {
  id: number;
  subject: string;
  state: ConversationState;
  mode: "agent" | "human";
  stopped: boolean;
  statusReason: string | null;
  offeredSlots: string[];
  company: { id: number; name: string; domain: string };
  contact: { name: string; title: string | null };
  messages: ThreadMessage[];
  log: { id: number; actor: "agent" | "human" | "system"; reason: string; createdAt: Date }[];
  /** A reply the assistant suggested when it handed the conversation over. */
  suggestion: { id: number; body: string } | null;
};

export async function getConversation(threadId: number): Promise<ConversationDetail | null> {
  await requireSession();
  const db = getDb();
  const [row] = await db
    .select({ thread: threads, contact: { name: contacts.name, title: contacts.title }, company: { id: companies.id, name: companies.name, domain: companies.domain } })
    .from(threads)
    .innerJoin(contacts, eq(contacts.id, threads.contactId))
    .innerJoin(companies, eq(companies.id, contacts.companyId))
    .where(eq(threads.id, threadId))
    .limit(1);
  if (!row) return null;

  const [messageRows, threadEmails, logRows] = await Promise.all([
    db.select().from(messages).where(eq(messages.threadId, threadId)).orderBy(asc(messages.id)),
    db.select({ id: emails.id, kind: emails.kind, status: emails.status, body: emails.body }).from(emails).where(eq(emails.threadId, threadId)).orderBy(desc(emails.id)),
    db.select().from(events).where(eq(events.threadId, threadId)).orderBy(asc(events.id)),
  ]);

  const kindOf = new Map(threadEmails.map((email) => [email.id, email.kind]));
  const sentByPerson = new Set(logRows.filter((event) => event.action === "reply.sent_by_human" && event.emailId !== null).map((event) => event.emailId));
  const authorOf = (message: (typeof messageRows)[number]): ThreadMessage["author"] => {
    if (message.direction === "inbound") return "prospect";
    if (message.emailId !== null && sentByPerson.has(message.emailId)) return "person";
    return message.emailId !== null && kindOf.get(message.emailId) === "first_email" ? "first_email" : "assistant";
  };

  const suggestion = threadEmails.find((email) => email.kind === "reply" && email.status === "needs_human");
  return {
    id: row.thread.id,
    subject: row.thread.subject,
    state: conversationState(row.thread.status, row.thread.mode),
    mode: row.thread.mode,
    stopped: row.thread.status === "stopped",
    statusReason: row.thread.statusReason,
    offeredSlots: row.thread.offeredSlots,
    company: row.company,
    contact: row.contact,
    messages: messageRows.map((message) => ({ id: message.id, direction: message.direction, simulated: message.simulated, body: message.body, createdAt: message.createdAt, author: authorOf(message) })),
    log: logRows.map((event) => ({ id: event.id, actor: event.actor, reason: event.reason, createdAt: event.createdAt })),
    suggestion: suggestion ? { id: suggestion.id, body: suggestion.body } : null,
  };
}

export type CallRow = {
  id: number;
  startAt: Date;
  status: "confirmed" | "cancelled";
  meetingUrl: string | null;
  contactName: string;
  companyName: string;
  companyId: number;
  threadId: number | null;
};

/** Booked calls, split by the clock: upcoming (soonest first) and earlier (latest first). */
export async function listCalls(): Promise<{ upcoming: CallRow[]; past: CallRow[] }> {
  await requireSession();
  const rows = await getDb()
    .select({
      id: bookings.id,
      startAt: bookings.startAt,
      status: bookings.status,
      meetingUrl: bookings.meetingUrl,
      contactName: contacts.name,
      companyName: companies.name,
      companyId: companies.id,
      threadId: bookings.threadId,
    })
    .from(bookings)
    .innerJoin(contacts, eq(contacts.id, bookings.contactId))
    .innerJoin(companies, eq(companies.id, contacts.companyId))
    .orderBy(asc(bookings.startAt));
  const now = Date.now();
  return { upcoming: rows.filter((row) => row.startAt.getTime() >= now), past: rows.filter((row) => row.startAt.getTime() < now).reverse() };
}

/** What the Today page shows: three numbers, and which call is next. */
export type TodayCounts = {
  emailsToReview: number;
  needYou: number;
  callsBooked: number;
  nextCall: { startAt: Date; contactName: string; companyName: string } | null;
};

export async function todayCounts(): Promise<TodayCounts> {
  await requireSession();
  const db = getDb();
  const upcoming = and(eq(bookings.status, "confirmed"), gte(bookings.startAt, new Date()));
  const [[review], [needYou], [calls], [next]] = await Promise.all([
    db.select({ n: count() }).from(emails).where(and(eq(emails.kind, "first_email"), inArray(emails.status, ["pending_review", "needs_human"]))),
    db.select({ n: count() }).from(threads).where(eq(threads.status, "needs_human")),
    db.select({ n: count() }).from(bookings).where(upcoming),
    db
      .select({ startAt: bookings.startAt, contactName: contacts.name, companyName: companies.name })
      .from(bookings)
      .innerJoin(contacts, eq(contacts.id, bookings.contactId))
      .innerJoin(companies, eq(companies.id, contacts.companyId))
      .where(upcoming)
      .orderBy(asc(bookings.startAt))
      .limit(1),
  ]);
  return { emailsToReview: review.n, needYou: needYou.n, callsBooked: calls.n, nextCall: next ?? null };
}

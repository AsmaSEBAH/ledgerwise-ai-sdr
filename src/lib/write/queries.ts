import "server-only";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { requireSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { companies, contacts, emails, evidence, qualifications, sourcePages, type CheckResult } from "@/lib/db/schema";
import { checkWarnings } from "@/lib/leads/present";
import type { EvidenceItem } from "@/lib/leads/queries";
import type { Tier } from "@/lib/qualify/score";
import { withSourceDate } from "@/lib/source-date";
import { emailUse } from "./usable";

export type ReviewItem = {
  id: number;
  status: "pending_review" | "needs_human";
  subject: string;
  body: string;
  toEmail: string;
  contact: { name: string; role: string | null; named: boolean };
  company: { id: number; name: string; domain: string };
  tier: Tier;
  score: number;
  /** For example "Check location". */
  warnings: string[];
  checks: CheckResult[];
  /** The verified facts the email cites, with their quotes. Only verified evidence is ever loaded. */
  facts: EvidenceItem[];
};

// The queue of emails waiting for a person: first the ones the assistant could not finish, then the best
// leads. One definition, used by the list AND by the "which email is next?" lookup, so they cannot disagree.
const WAITING = and(eq(emails.kind, "first_email"), inArray(emails.status, ["pending_review", "needs_human"]));
const QUEUE_ORDER = [sql`case when ${emails.status} = 'needs_human' then 0 else 1 end`, desc(qualifications.score), emails.id] as const;

/** The ids of the waiting emails, in the order the review screen shows them. */
export async function reviewQueueIds(): Promise<number[]> {
  await requireSession();
  const rows = await getDb()
    .select({ id: emails.id })
    .from(emails)
    .innerJoin(contacts, eq(contacts.id, emails.contactId))
    .innerJoin(companies, eq(companies.id, contacts.companyId))
    .innerJoin(qualifications, eq(qualifications.companyId, companies.id))
    .where(WAITING)
    .orderBy(...QUEUE_ORDER);
  return rows.map((row) => row.id);
}

/** Drafts waiting for a person, in queue order. */
export async function listReviewItems(): Promise<ReviewItem[]> {
  await requireSession();
  const db = getDb();
  const rows = await db
    .select({
      id: emails.id,
      status: emails.status,
      subject: emails.subject,
      body: emails.body,
      toEmail: emails.toEmail,
      evidenceIds: emails.evidenceIds,
      checks: emails.checks,
      contactName: contacts.name,
      contactRole: contacts.title,
      contactEvidenceId: contacts.evidenceId,
      companyId: companies.id,
      companyName: companies.name,
      domain: companies.domain,
      tier: qualifications.tier,
      score: qualifications.score,
      criteria: qualifications.criteria,
    })
    .from(emails)
    .innerJoin(contacts, eq(contacts.id, emails.contactId))
    .innerJoin(companies, eq(companies.id, contacts.companyId))
    .innerJoin(qualifications, eq(qualifications.companyId, companies.id))
    .where(WAITING)
    .orderBy(...QUEUE_ORDER);

  const wanted = [...new Set(rows.flatMap((row) => row.evidenceIds))];
  const facts =
    wanted.length === 0
      ? []
      : await db
          .select({
            id: evidence.id,
            category: evidence.category,
            fact: evidence.fact,
            quote: evidence.quote,
            sourceUrl: evidence.sourceUrl,
            sourceTitle: evidence.sourceTitle,
            publishedAt: sourcePages.publishedAt,
            fetchedAt: sourcePages.fetchedAt,
          })
          .from(evidence)
          .leftJoin(sourcePages, eq(sourcePages.url, evidence.sourceUrl))
          .where(and(inArray(evidence.id, wanted), eq(evidence.verified, true)));
  const byId = new Map<number, EvidenceItem>(facts.map(withSourceDate).map((item) => [item.id, item]));
  const now = new Date();

  return rows.map((row) => ({
    id: row.id,
    status: row.status as ReviewItem["status"],
    subject: row.subject,
    body: row.body,
    toEmail: row.toEmail,
    contact: { name: row.contactName, role: row.contactRole, named: row.contactEvidenceId !== null },
    company: { id: row.companyId, name: row.companyName, domain: row.domain },
    tier: row.tier,
    score: row.score,
    warnings: checkWarnings(row.criteria, row.tier),
    checks: row.checks,
    // A draft written before the 24-month / own-page rule may cite a fact emails may no longer use: flag it.
    facts: row.evidenceIds.flatMap((id) => {
      const item = byId.get(id);
      if (!item) return [];
      const use = emailUse(item, row.domain, now);
      return [use.usable ? item : { ...item, notForEmails: use.reason }];
    }),
  }));
}

/** How many drafts wait for a person (for the menu and the Today page). */
export async function countReviewItems(): Promise<number> {
  await requireSession();
  const [row] = await getDb()
    .select({ n: sql<number>`count(*)::int` })
    .from(emails)
    .where(and(eq(emails.kind, "first_email"), inArray(emails.status, ["pending_review", "needs_human"])));
  return row?.n ?? 0;
}

/** The first-email state of one lead, for the "Write email" button on its page. */
export async function emailStateOfLead(companyId: number): Promise<"none" | "waiting" | "sent" | "rejected"> {
  await requireSession();
  const rows = await getDb()
    .select({ status: emails.status })
    .from(emails)
    .innerJoin(contacts, eq(contacts.id, emails.contactId))
    .where(and(eq(contacts.companyId, companyId), eq(emails.kind, "first_email")));
  if (rows.some((row) => row.status === "pending_review" || row.status === "needs_human" || row.status === "approved")) return "waiting";
  if (rows.some((row) => row.status === "sent")) return "sent";
  if (rows.length > 0) return "rejected";
  return "none";
}

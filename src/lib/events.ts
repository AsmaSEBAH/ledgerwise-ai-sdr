import "server-only";
import { getDb } from "@/lib/db";
import { events, type EVENT_ACTORS } from "@/lib/db/schema";

export type EventInput = {
  actor: (typeof EVENT_ACTORS)[number];
  action: string; // e.g. "email.approved"
  reason: string; // plain English: why it happened
  userId?: number | null;
  companyId?: number | null;
  contactId?: number | null;
  threadId?: number | null;
  emailId?: number | null;
  data?: Record<string, unknown>;
};

/** One line in the audit log: who did what, and why. */
export async function logEvent(input: EventInput): Promise<void> {
  await getDb().insert(events).values({
    actor: input.actor,
    action: input.action,
    reason: input.reason,
    userId: input.userId ?? null,
    companyId: input.companyId ?? null,
    contactId: input.contactId ?? null,
    threadId: input.threadId ?? null,
    emailId: input.emailId ?? null,
    data: input.data,
  });
}

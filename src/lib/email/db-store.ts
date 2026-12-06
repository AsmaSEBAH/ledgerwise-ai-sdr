import "server-only";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { emails, settings, suppressions, threads } from "@/lib/db/schema";
import type { EmailToSend, SendStore } from "./send";

/** Reads and writes what sendEmail() needs, in the real database. */
export const dbSendStore: SendStore = {
  async loadSuppressions() {
    return getDb().select({ kind: suppressions.kind, value: suppressions.value }).from(suppressions);
  },

  async isPaused() {
    const [row] = await getDb().select({ paused: settings.agentPaused }).from(settings).where(eq(settings.id, 1)).limit(1);
    return row?.paused ?? false;
  },

  async ensureThread(email: EmailToSend) {
    if (email.threadId !== null) return email.threadId;
    const [thread] = await getDb()
      .insert(threads)
      .values({ contactId: email.contactId, subject: email.subject, mode: "agent", status: "open" })
      .returning({ id: threads.id });
    return thread.id;
  },

  async markSent(emailId: number, threadId: number) {
    const now = new Date();
    await getDb().update(emails).set({ status: "sent", sentAt: now, threadId }).where(eq(emails.id, emailId));
    await getDb().update(threads).set({ lastMessageAt: now }).where(eq(threads.id, threadId));
  },
};

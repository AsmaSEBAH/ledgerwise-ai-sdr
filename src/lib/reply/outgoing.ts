import "server-only";
import type { CheckResult } from "@/lib/db/schema";
import { SENDER_EMAIL } from "@/lib/email/addresses";
import { dbSendStore } from "@/lib/email/db-store";
import { SandboxSender } from "@/lib/email/sandbox-sender";
import { sendEmail } from "@/lib/email/send";
import { cancelEmail, createReplyEmail, replySubject, type LoadedThread } from "./store";

const sender = new SandboxSender();

/**
 * Sends one reply, by the assistant or by a person, through the single sending function.
 * Throws SendRefusedError when the rules say no (a do-not-contact entry, or the assistant paused).
 * Returns the email's id.
 */
export async function sendReply(loaded: LoadedThread, body: string, checks: CheckResult[]): Promise<number> {
  const emailId = await createReplyEmail({ loaded, body, status: "approved", checks });
  try {
    await sendEmail(
      {
        id: emailId,
        contactId: loaded.contact.id,
        threadId: loaded.thread.id,
        toEmail: loaded.prospectEmail,
        subject: replySubject(loaded.thread.subject),
        body,
        companyDomain: loaded.company.domain,
      },
      { store: dbSendStore, sender, fromEmail: SENDER_EMAIL },
    );
  } catch (error) {
    await cancelEmail(emailId);
    throw error;
  }
  return emailId;
}

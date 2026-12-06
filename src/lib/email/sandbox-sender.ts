import "server-only";
import { getDb } from "@/lib/db";
import { messages } from "@/lib/db/schema";
import type { EmailSender, OutboundMessage } from "./send";

/**
 * Demo mode: "sending" only stores the email as an outbound message in its thread. Nothing is
 * delivered to anyone. (D6: the companies are real, Ledgerwise is fictional.)
 */
export class SandboxSender implements EmailSender {
  async send(message: OutboundMessage): Promise<{ messageId: number }> {
    const [row] = await getDb()
      .insert(messages)
      .values({
        threadId: message.threadId,
        direction: "outbound",
        simulated: false,
        fromEmail: message.fromEmail,
        toEmail: message.toEmail,
        subject: message.subject,
        body: message.body,
        emailId: message.emailId,
      })
      .returning({ id: messages.id });
    return { messageId: row.id };
  }
}

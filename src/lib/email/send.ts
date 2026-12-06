// The ONE function every outgoing email goes through. It refuses before anything is stored:
//   - to an address or company on the "never contact again" list;
//   - while the assistant is paused (Settings).
// Pure logic with its storage passed in, so the rules can be tested without a database.
import { findSuppression, type SuppressionRow } from "./suppression";

export type EmailToSend = {
  id: number;
  contactId: number;
  /** null for a first email: the thread is created when it is sent. */
  threadId: number | null;
  toEmail: string;
  subject: string;
  body: string;
  /** The company's website domain, so a suppressed company is refused whatever address is used. */
  companyDomain: string | null;
};

export type OutboundMessage = {
  threadId: number;
  fromEmail: string;
  toEmail: string;
  subject: string;
  body: string;
  emailId: number;
};

/** Where an email goes. Today only the sandbox exists; a real provider would implement the same interface. */
export interface EmailSender {
  send(message: OutboundMessage): Promise<{ messageId: number }>;
}

export type SendStore = {
  loadSuppressions(): Promise<SuppressionRow[]>;
  isPaused(): Promise<boolean>;
  /** The email's thread, or a new one (first email). */
  ensureThread(email: EmailToSend): Promise<number>;
  markSent(emailId: number, threadId: number): Promise<void>;
};

/** Thrown when the rules say this email must not go out. `reason` is plain English for the screen. */
export class SendRefusedError extends Error {
  constructor(
    readonly code: "suppressed" | "paused",
    readonly reason: string,
  ) {
    super(reason);
    this.name = "SendRefusedError";
  }
}

export async function sendEmail(
  email: EmailToSend,
  deps: { store: SendStore; sender: EmailSender; fromEmail: string },
): Promise<{ threadId: number; messageId: number }> {
  const { store, sender, fromEmail } = deps;

  const hit = findSuppression(await store.loadSuppressions(), email.toEmail, email.companyDomain);
  if (hit) {
    throw new SendRefusedError(
      "suppressed",
      `${hit.kind === "domain" ? "This company" : "This contact"} asked us to stop, so nothing is sent (do-not-contact list: ${hit.value}).`,
    );
  }
  if (await store.isPaused()) {
    throw new SendRefusedError("paused", "The assistant is paused in Settings, so nothing is sent.");
  }

  const threadId = await store.ensureThread(email);
  const { messageId } = await sender.send({
    threadId,
    fromEmail,
    toEmail: email.toEmail,
    subject: email.subject,
    body: email.body,
    emailId: email.id,
  });
  await store.markSent(email.id, threadId);
  return { threadId, messageId };
}

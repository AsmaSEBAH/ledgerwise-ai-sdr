import "server-only";
import { SendRefusedError } from "@/lib/email/send";
import { logEvent } from "@/lib/events";
import { failedChecks, noPriceCheck } from "@/lib/write/validators";
import { sendReply } from "./outgoing";
import { cancelSuggestions, loadThread, setThread, type LoadedThread } from "./store";

// What a person can do with a conversation: take it over, hand it back, or write the reply.

export type HumanResult = { ok: boolean; message: string };

const ids = (loaded: LoadedThread) => ({ threadId: loaded.thread.id, contactId: loaded.contact.id, companyId: loaded.company.id });

export async function takeOver(threadId: number, userId: number): Promise<HumanResult> {
  const loaded = await loadThread(threadId);
  if (!loaded) return { ok: false, message: "This conversation no longer exists." };
  if (loaded.thread.mode === "human") return { ok: true, message: "You already have this conversation." };
  await setThread(threadId, { mode: "human" });
  await logEvent({ actor: "human", userId, action: "thread.taken_over", reason: "You took over this conversation. The assistant will not answer until you hand it back.", ...ids(loaded) });
  return { ok: true, message: "You have taken over. The assistant will not answer in this conversation." };
}

export async function handBack(threadId: number, userId: number): Promise<HumanResult> {
  const loaded = await loadThread(threadId);
  if (!loaded) return { ok: false, message: "This conversation no longer exists." };
  if (loaded.thread.status === "stopped") return { ok: false, message: "This person asked us to stop, so the assistant stays out of this conversation." };
  await setThread(threadId, { mode: "agent", ...(loaded.thread.status === "needs_human" ? { status: "open" as const, statusReason: null } : {}) });
  await logEvent({ actor: "human", userId, action: "thread.handed_back", reason: "You handed this conversation back. The assistant answers the next reply.", ...ids(loaded) });
  return { ok: true, message: "Handed back. The assistant will answer the next reply from this person." };
}

/** A person's reply goes through the same sending function, so the do-not-contact list still applies. */
export async function sendHumanReply(threadId: number, userId: number, body: string): Promise<HumanResult> {
  const text = body.replace(/\r\n/g, "\n").trim();
  if (text === "") return { ok: false, message: "Write a reply first." };
  const loaded = await loadThread(threadId);
  if (!loaded) return { ok: false, message: "This conversation no longer exists." };

  // Ledgerwise never quotes a price in writing, whoever writes the email.
  const price = noPriceCheck(text);
  if (failedChecks([price]).length > 0) return { ok: false, message: `Not sent. ${price.detail}` };

  try {
    const emailId = await sendReply(loaded, text, [price]);
    await cancelSuggestions(threadId);
    // Writing to the prospect yourself means you have the conversation; "booked" stays booked.
    await setThread(threadId, { mode: "human", statusReason: null, ...(loaded.thread.status === "booked" ? {} : { status: "open" as const }) });
    await logEvent({ actor: "human", userId, action: "reply.sent_by_human", reason: "You replied to the prospect. (Demo mode: stored, never delivered.)", ...ids(loaded), emailId });
    return { ok: true, message: "Reply sent (demo mode: stored, never delivered)." };
  } catch (error) {
    if (error instanceof SendRefusedError) return { ok: false, message: `Not sent. ${error.reason}` };
    throw error;
  }
}

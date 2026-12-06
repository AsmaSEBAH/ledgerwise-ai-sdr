"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth/session";
import { setFlash } from "@/lib/flash";
import { idAfterAction } from "@/lib/write/queue";
import { reviewQueueIds } from "@/lib/write/queries";
import { approveAndSend, rejectEmail, saveEdit } from "@/lib/write/review";

/** Where to go once an email has left the queue: straight to the next one, or the empty page. */
const goTo = (emailId: number | null, notice: "sent" | "rejected") => `/review?${emailId === null ? "" : `email=${emailId}&`}notice=${notice}`;

/**
 * One form, three buttons: the button that was pressed arrives as "intent".
 * Every outcome ends with a redirect (see src/lib/flash.ts for why). After an approve or a reject the
 * redirect names the NEXT email, so a person can work through the queue without going back to a list.
 */
export async function reviewEmailAction(emailId: number, formData: FormData): Promise<void> {
  const session = await requireSession(); // server actions can be called directly, so check again here
  const intent = String(formData.get("intent") ?? "");
  const subject = String(formData.get("subject") ?? "").slice(0, 300);
  const body = String(formData.get("body") ?? "").slice(0, 10_000);

  // Worked out BEFORE the action: afterwards the email is no longer in the queue.
  let nextId: number | null = null;
  let result: { ok: boolean; message: string };
  try {
    nextId = idAfterAction(await reviewQueueIds(), emailId);
    if (intent === "approve") result = await approveAndSend(emailId, session.userId, { subject, body });
    else if (intent === "save") result = await saveEdit(emailId, session.userId, { subject, body });
    else if (intent === "reject") result = await rejectEmail(emailId, session.userId, String(formData.get("reason") ?? ""));
    else result = { ok: false, message: "Unknown button." };
  } catch (error) {
    console.error("Review action failed:", error instanceof Error ? error.message : error);
    result = { ok: false, message: "Something went wrong. Nothing was sent. Please try again." };
  }

  revalidatePath("/review");
  revalidatePath("/");
  revalidatePath("/conversations");
  // Outside the try block: redirect() works by throwing.
  if (result.ok && intent === "approve") redirect(goTo(nextId, "sent"));
  if (result.ok && intent === "reject") redirect(goTo(nextId, "rejected"));
  // Anything else (a saved edit, a refused approval) stays on the same email, with the message.
  await setFlash({ scope: "review", ref: emailId, ok: result.ok, message: result.message });
  redirect(`/review?email=${emailId}`);
}

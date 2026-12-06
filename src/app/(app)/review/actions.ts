"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth/session";
import { setFlash } from "@/lib/flash";
import { approveAndSend, rejectEmail, saveEdit } from "@/lib/write/review";

/**
 * One form, three buttons: the button that was pressed arrives as "intent".
 * Every outcome ends with a redirect (see src/lib/flash.ts for why).
 */
export async function reviewEmailAction(emailId: number, formData: FormData): Promise<void> {
  const session = await requireSession(); // server actions can be called directly, so check again here
  const intent = String(formData.get("intent") ?? "");
  const subject = String(formData.get("subject") ?? "").slice(0, 300);
  const body = String(formData.get("body") ?? "").slice(0, 10_000);

  let result: { ok: boolean; message: string };
  try {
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
  if (result.ok && intent === "approve") redirect("/review?notice=sent");
  if (result.ok && intent === "reject") redirect("/review?notice=rejected");
  await setFlash({ scope: "review", ref: emailId, ok: result.ok, message: result.message });
  redirect("/review");
}

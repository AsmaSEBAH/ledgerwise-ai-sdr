"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { WEB_REQUEST_BUDGET_MS } from "@/lib/ai/run-chain";
import { requireSession } from "@/lib/auth/session";
import { setFlash } from "@/lib/flash";
import { draftFirstEmail } from "@/lib/write/draft";

/** The "Write email" button on a lead's page. Ends with a redirect (see src/lib/flash.ts). */
export async function writeEmailAction(companyId: number): Promise<void> {
  await requireSession(); // server actions can be called directly, so check again here
  let problem: string | null = null;
  let emailId: number | null = null;
  try {
    const outcome = await draftFirstEmail(companyId, { force: true, deadlineAt: Date.now() + WEB_REQUEST_BUDGET_MS });
    if (outcome.status === "skipped") problem = outcome.reason;
    else emailId = outcome.emailId;
  } catch (error) {
    console.error("Writing an email failed:", error instanceof Error ? error.message : error);
    problem = "The assistant could not write the email right now (the AI service is busy). Please try again in a minute.";
  }

  if (problem) {
    await setFlash({ scope: "lead", ref: companyId, ok: false, message: problem });
    redirect(`/leads/${companyId}`);
  }
  revalidatePath("/review");
  revalidatePath("/");
  // Straight to the new email (the review screen shows one email at a time).
  redirect(emailId === null ? "/review?notice=drafted" : `/review?email=${emailId}&notice=drafted`);
}

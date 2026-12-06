"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { requireSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { settings } from "@/lib/db/schema";
import { logEvent } from "@/lib/events";

/** Pause or resume the assistant. While paused, sendEmail() refuses everything and replies wait for a person. */
export async function setPausedAction(paused: boolean, returnTo: string = "/settings"): Promise<void> {
  const session = await requireSession(); // server actions can be called directly, so check again here
  await getDb().update(settings).set({ agentPaused: paused, updatedAt: new Date() }).where(eq(settings.id, 1));
  await logEvent({
    actor: "human",
    userId: session.userId,
    action: paused ? "settings.paused" : "settings.resumed",
    reason: paused ? "You paused the assistant. It sends nothing and answers no one." : "You resumed the assistant.",
  });
  revalidatePath("/settings");
  revalidatePath("/", "layout");
  // The button is on Settings and on Today: go back to the page it was pressed on. Only these two are
  // allowed, because the argument comes from the browser.
  redirect(returnTo === "/" ? "/" : "/settings");
}

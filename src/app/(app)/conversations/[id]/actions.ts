"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireSession } from "@/lib/auth/session";
import { setFlash } from "@/lib/flash";
import { handleInbound } from "@/lib/reply/handle";
import { handBack, sendHumanReply, takeOver } from "@/lib/reply/human";
import { presetText } from "@/lib/reply/present";

type Result = { ok: boolean; message: string };

/** Every button ends the same way: a short message, then back to the conversation. */
async function finish(threadId: number, result: Result): Promise<never> {
  revalidatePath("/conversations");
  revalidatePath(`/conversations/${threadId}`);
  revalidatePath("/calls");
  revalidatePath("/");
  await setFlash({ scope: "conversation", ref: threadId, ok: result.ok, message: result.message });
  redirect(`/conversations/${threadId}`);
}

const FAILED: Result = { ok: false, message: "Something went wrong. Please try again in a minute." };

export async function takeOverAction(threadId: number): Promise<void> {
  const session = await requireSession(); // server actions can be called directly, so check again here
  let result: Result;
  try {
    result = await takeOver(threadId, session.userId);
  } catch (error) {
    console.error("Take over failed:", error instanceof Error ? error.message : error);
    result = FAILED;
  }
  return finish(threadId, result);
}

export async function handBackAction(threadId: number): Promise<void> {
  const session = await requireSession();
  let result: Result;
  try {
    result = await handBack(threadId, session.userId);
  } catch (error) {
    console.error("Hand back failed:", error instanceof Error ? error.message : error);
    result = FAILED;
  }
  return finish(threadId, result);
}

export async function sendReplyAction(threadId: number, formData: FormData): Promise<void> {
  const session = await requireSession();
  let result: Result;
  try {
    result = await sendHumanReply(threadId, session.userId, String(formData.get("body") ?? "").slice(0, 10_000));
  } catch (error) {
    console.error("Sending a reply failed:", error instanceof Error ? error.message : error);
    result = { ok: false, message: "Something went wrong. Nothing was sent. Please try again." };
  }
  return finish(threadId, result);
}

/** The demo's "prospect" box. The message goes through the same function a real email would. */
export async function simulateReplyAction(threadId: number, formData: FormData): Promise<void> {
  await requireSession();
  const preset = String(formData.get("preset") ?? "");
  // A preset's text comes from our list, never from the browser.
  const text = preset ? presetText(preset) : String(formData.get("text") ?? "").trim().slice(0, 5000);
  if (!text) return finish(threadId, { ok: false, message: "Write a message as the prospect, or pick one of the examples." });

  let result: Result;
  try {
    const outcome = await handleInbound(threadId, text, { simulated: true });
    result = { ok: true, message: outcome.message };
  } catch (error) {
    console.error("Simulated reply failed:", error instanceof Error ? error.message : error);
    result = { ok: false, message: "The assistant could not process this message right now (the AI service may be busy). Please try again in a minute." };
  }
  return finish(threadId, result);
}

import "server-only";
import { createCalClient, type BookingRequest, type BookedCall } from "@/lib/calendar/cal";
import { demoAttendeeEmail, liveCalendar } from "@/lib/calendar/live";
import { eventTypeConfigFromEnv } from "@/lib/calendar/event-type";
import { dbSendStore } from "@/lib/email/db-store";
import { SendRefusedError } from "@/lib/email/send";
import { logEvent } from "@/lib/events";
import { formatCallTime } from "@/lib/format";
import { loadKb } from "@/lib/kb";
import { failedChecks } from "@/lib/write/validators";
import { validateReply } from "./checks";
import { confirmBookingText, wrapReply } from "./compose";
import { decideReply, type DecideDeps } from "./decide";
import { checkStop } from "./guard";
import { WEB_REQUEST_BUDGET_MS } from "@/lib/ai/run-chain";
import { modelSteps } from "./model-steps";
import { sendReply } from "./outgoing";
import {
  cancelSuggestions,
  createReplyEmail,
  lastOutboundBody,
  loadThread,
  recordStop,
  saveBooking,
  saveInboundMessage,
  setThread,
  type LoadedThread,
} from "./store";
import type { Classification, Decision } from "./types";

// handleInbound() is the ONE function a prospect's message goes through, whether it comes from the
// in-app simulator or from POST /api/inbound (where a real mailbox would call it):
//   1. save the message  2. stop guard (code, before any model)  3. a person has the thread, or the
//   assistant is paused → stop here  4-6. decideReply() reads, routes and checks  7. apply the
//   decision: send through sendEmail(), book, hand over or stop. Every step is logged in `events`.

export type HandleOutcome = {
  outcome: "stopped" | "replied" | "booked" | "needs_human";
  /** Plain English, for the screen. */
  message: string;
};

/** What the agent needs from the outside world. Scripts and tests can swap it. */
export type HandleDeps = {
  decide: DecideDeps;
  book: (request: BookingRequest) => Promise<BookedCall>;
  attendeeEmail: () => string;
  now: () => Date;
};

export function liveHandleDeps(threadId: number): HandleDeps {
  // One deadline for all the model calls of this message: a hanging model must end in a hand-off to a person, not a 504.
  const steps = modelSteps({ threadId, deadlineAt: Date.now() + WEB_REQUEST_BUDGET_MS });
  // The calendar is created on first use, so a missing Cal.com key hands the thread to a person
  // instead of breaking the whole message.
  const calendar = () => {
    const config = eventTypeConfigFromEnv();
    if (!config.apiKey) throw new Error("Calendar booking is not set up (CAL_API_KEY is missing).");
    return createCalClient({ ...config, apiKey: config.apiKey });
  };
  return {
    decide: { kb: loadKb(), classify: steps.classify, writeAnswer: steps.writeAnswer, freeSlots: (from, to) => calendar().freeSlots(from, to) },
    book: (request) => liveCalendar().book(request),
    attendeeEmail: demoAttendeeEmail,
    now: () => new Date(),
  };
}

const ids = (loaded: LoadedThread) => ({ threadId: loaded.thread.id, contactId: loaded.contact.id, companyId: loaded.company.id });

async function handToPerson(loaded: LoadedThread, reason: string, suggestedBody: string | null, classification: Classification | null): Promise<HandleOutcome> {
  await cancelSuggestions(loaded.thread.id);
  if (suggestedBody) {
    const checks = validateReply(suggestedBody, { askedIfBot: false, requireSignature: true });
    await createReplyEmail({ loaded, body: suggestedBody, status: "needs_human", checks });
  }
  await setThread(loaded.thread.id, { status: "needs_human", statusReason: reason });
  await logEvent({
    actor: "agent",
    action: "thread.handed_to_human",
    reason: `${reason} Nothing was sent.`,
    ...ids(loaded),
    data: classification ? { intent: classification.intent, confidence: classification.confidence } : undefined,
  });
  return { outcome: "needs_human", message: `Handed to you: ${reason}` };
}

async function stopThread(loaded: LoadedThread, messageId: number, matched: string, what: string): Promise<HandleOutcome> {
  const { cancelledEmails } = await recordStop(loaded, messageId, what);
  await logEvent({
    actor: "agent",
    action: "thread.stopped",
    reason: `The message said ${what} ("${matched}"). ${loaded.contact.name} and ${loaded.company.name} are on the do-not-contact list, ${cancelledEmails} waiting email${cancelledEmails === 1 ? " was" : "s were"} cancelled, and nothing was sent.`,
    ...ids(loaded),
    data: { matched },
  });
  return { outcome: "stopped", message: "They asked us to stop. They are on the do-not-contact list and nothing was sent." };
}

type SendOptions = {
  askedIfBot: boolean;
  /** Plain English, for the audit log. */
  why: string;
  /** Times offered in this reply, to remember for when the prospect picks one. */
  offeredSlots?: string[];
  /** What the thread shows afterwards. Default: "open" (the assistant is handling it). */
  thenStatus?: "open" | "booked";
  thenReason?: string | null;
  data?: Record<string, unknown>;
};

/** Sends a checked reply and records it. If the sending rules refuse, a person gets the thread. Null = sent. */
async function sendAndRecord(loaded: LoadedThread, body: string, options: SendOptions): Promise<HandleOutcome | null> {
  // Checked again right before sending: the last line of defence for the Ledgerwise rules.
  const checks = validateReply(body, { askedIfBot: options.askedIfBot, requireSignature: true });
  const failed = failedChecks(checks);
  if (failed.length > 0) {
    return handToPerson(loaded, `A check failed on the reply, so nothing was sent: ${failed.map((check) => check.detail ?? check.check).join(" ")}`, null, null);
  }
  try {
    const emailId = await sendReply(loaded, body, checks);
    await cancelSuggestions(loaded.thread.id);
    await setThread(loaded.thread.id, {
      status: options.thenStatus ?? "open",
      statusReason: options.thenReason ?? null,
      ...(options.offeredSlots && options.offeredSlots.length > 0 ? { offeredSlots: options.offeredSlots } : {}),
    });
    await logEvent({ actor: "agent", action: "reply.sent", reason: `${options.why} (Demo mode: stored, never delivered.)`, ...ids(loaded), emailId, data: options.data });
    return null;
  } catch (error) {
    if (error instanceof SendRefusedError) return handToPerson(loaded, error.reason, null, null);
    throw error;
  }
}

async function applyDecision(loaded: LoadedThread, decision: Decision, deps: HandleDeps, messageId: number): Promise<HandleOutcome> {
  if (decision.kind === "stop") return stopThread(loaded, messageId, decision.matched, decision.reason);
  if (decision.kind === "handoff") return handToPerson(loaded, decision.reason, decision.suggestedBody, decision.classification);

  if (decision.kind === "reply") {
    const data = { action: decision.action, kbIds: decision.kbIds, intent: decision.classification?.intent ?? null };
    const failure = await sendAndRecord(loaded, decision.body, { askedIfBot: decision.action === "disclose_ai", why: decision.reason, offeredSlots: decision.offeredSlots, data });
    return failure ?? { outcome: "replied", message: `The assistant replied. ${decision.reason}` };
  }

  // decision.kind === "book"
  let booked: BookedCall;
  try {
    booked = await deps.book({ startIso: decision.slotIso, name: loaded.contact.name, email: deps.attendeeEmail() });
  } catch (error) {
    const why = (error instanceof Error ? error.message : String(error)).replace(/\s+/g, " ").slice(0, 200);
    return handToPerson(loaded, `The booking did not go through (${why}), so nothing was confirmed.`, wrapReply(loaded.firstName, "I'm sorry, that time is no longer available. What other days and times work for you?"), decision.classification);
  }
  await saveBooking({ loaded, uid: booked.uid, startIso: booked.startIso, endIso: booked.endIso, attendeeEmail: deps.attendeeEmail(), meetingUrl: booked.meetingUrl });
  const when = formatCallTime(new Date(booked.startIso));
  await logEvent({ actor: "agent", action: "call.booked", reason: `Booked the intro call for ${when} on the Ledgerwise calendar. The invite goes to the demo address, never to the prospect.`, ...ids(loaded), data: { bookingUid: booked.uid } });

  const failure = await sendAndRecord(loaded, wrapReply(loaded.firstName, confirmBookingText(booked.startIso)), {
    askedIfBot: false,
    why: "Confirmed the booked time to the prospect.",
    thenStatus: "booked",
    thenReason: `Call booked for ${when}.`,
    data: { bookingUid: booked.uid },
  });
  // The call IS booked even if the confirmation could not be sent: say so, so a person can confirm it.
  if (failure) {
    await setThread(loaded.thread.id, { status: "needs_human", statusReason: `The call is booked for ${when}, but the confirmation email was not sent. Please confirm it yourself.` });
    return { outcome: "needs_human", message: "The call is booked, but the confirmation could not be sent. Please confirm it yourself." };
  }
  return { outcome: "booked", message: `Booked ${when} and confirmed it to the prospect.` };
}

export async function handleInbound(
  threadId: number,
  text: string,
  options: { simulated: boolean },
  deps: HandleDeps = liveHandleDeps(threadId),
): Promise<HandleOutcome> {
  const loaded = await loadThread(threadId);
  if (!loaded) throw new Error("This conversation does not exist.");
  const message = text.trim().slice(0, 5000);

  // 1. Save the message.
  const messageId = await saveInboundMessage(loaded, message, options.simulated);
  await logEvent({ actor: "system", action: "message.received", reason: options.simulated ? "A simulated reply from the prospect arrived." : "A reply from the prospect arrived.", ...ids(loaded), data: { messageId } });

  // 2. The stop guard runs first, in code, even when a person has taken over or the assistant is paused.
  const stop = checkStop(message);
  if (stop) return stopThread(loaded, messageId, stop.matched, stop.what);

  // Someone who already asked us to stop stays stopped; a person can look at the message.
  if (loaded.thread.status === "stopped") {
    await logEvent({ actor: "agent", action: "message.ignored", reason: "This conversation is stopped, so the assistant stays silent.", ...ids(loaded) });
    return { outcome: "stopped", message: "This conversation is stopped, so the assistant stayed silent." };
  }

  // 3. A person has taken over, or the assistant is paused: send nothing, tell the team.
  if (loaded.thread.mode === "human") return handToPerson(loaded, "You have taken over this conversation, so the assistant did not answer.", null, null);
  if (await dbSendStore.isPaused()) return handToPerson(loaded, "The assistant is paused in Settings, so it did not answer.", null, null);

  // 4-6. Read, route and check.
  const decision = await decideReply(
    { text: message, firstName: loaded.firstName, offered: loaded.thread.offeredSlots, lastOutbound: await lastOutboundBody(threadId), now: deps.now() },
    deps.decide,
  );
  if (decision.kind !== "stop") {
    const read = decision.classification;
    await logEvent({
      actor: "agent",
      action: "agent.decided",
      reason: read ? `Read the message as "${read.intent}" (${Math.round(read.confidence * 100)}% sure): ${read.reason}` : "Decided from the words in the message (no AI reading was needed or available).",
      ...ids(loaded),
      data: { decision: decision.kind, intent: read?.intent ?? null, confidence: read?.confidence ?? null },
    });
  }

  // 7. Apply.
  return applyDecision(loaded, decision, deps, messageId);
}

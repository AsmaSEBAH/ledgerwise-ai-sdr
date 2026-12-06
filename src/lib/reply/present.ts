// How conversations look to a sales person: plain-English status labels, and the simulator's presets.
// Pure, so it is tested.
import type { THREAD_MODES, THREAD_STATUSES } from "@/lib/db/schema";

export type ConversationState = { key: "needs_you" | "agent" | "yours" | "booked" | "stopped" | "closed"; label: string; style: string; hint: string };

const STATES: Record<ConversationState["key"], ConversationState> = {
  needs_you: { key: "needs_you", label: "Needs you", style: "border-amber-300 bg-amber-50 text-amber-900", hint: "The assistant sent nothing and is waiting for a person." },
  agent: { key: "agent", label: "Agent handling", style: "border-sky-200 bg-sky-50 text-sky-900", hint: "The assistant answers replies in this conversation." },
  yours: { key: "yours", label: "You're handling", style: "border-violet-200 bg-violet-50 text-violet-900", hint: "You took over. The assistant stays silent." },
  booked: { key: "booked", label: "Booked", style: "border-emerald-200 bg-emerald-50 text-emerald-800", hint: "An intro call is booked." },
  stopped: { key: "stopped", label: "Stopped", style: "border-rose-200 bg-rose-50 text-rose-800", hint: "They asked us to stop. Nobody contacts them again." },
  closed: { key: "closed", label: "Closed", style: "border-border bg-muted text-muted-foreground", hint: "This conversation is closed." },
};

export function conversationState(status: (typeof THREAD_STATUSES)[number], mode: (typeof THREAD_MODES)[number]): ConversationState {
  if (status === "needs_human") return STATES.needs_you;
  if (status === "booked") return STATES.booked;
  if (status === "stopped") return STATES.stopped;
  if (status === "closed") return STATES.closed;
  return mode === "human" ? STATES.yours : STATES.agent;
}

/** Sort order of the list: what needs a person first. */
export const STATE_ORDER: ConversationState["key"][] = ["needs_you", "yours", "agent", "booked", "stopped", "closed"];

/** One-click prospect replies for the simulator. The server maps the key to the text: the browser never supplies it. */
export const SIMULATOR_PRESETS = [
  { key: "question", label: "Asks a question", text: "What exactly do you do?" },
  { key: "objection", label: "We have an accountant", text: "We already have an accountant." },
  { key: "bot", label: "Are you a bot?", text: "Is this an automated email? Am I talking to a bot?" },
  { key: "price", label: "Asks the price", text: "How much do you charge per month?" },
  { key: "meeting", label: "Let's talk", text: "Sure, happy to chat. What times do you have next week?" },
  { key: "pick", label: "Picks the first time", text: "The first time you sent works for me. Please book it." },
  { key: "stop", label: "Stop", text: "Please remove me from your list." },
] as const;

export function presetText(key: string): string | null {
  return SIMULATOR_PRESETS.find((preset) => preset.key === key)?.text ?? null;
}

/** Who did something, in the words of the audit log shown on a conversation. */
export const ACTOR_LABELS = { agent: "Assistant", human: "You", system: "System" } as const;

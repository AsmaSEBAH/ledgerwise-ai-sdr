import { z } from "zod";

// What a prospect's message can be. The model picks one; code decides what to do with it.
export const INTENTS = [
  "question",
  "objection",
  "wants_meeting",
  "picks_time",
  "asks_price",
  "asks_if_bot",
  "out_of_office",
  "wrong_person",
  "other",
] as const;
export type Intent = (typeof INTENTS)[number];

/** What the model must return. Checked with Zod; anything else is an error, never "parsed" free text. */
export const classificationSchema = z.object({
  intent: z.enum(INTENTS),
  /** 0 to 1: how sure the model is. Below MIN_CONFIDENCE the thread goes to a person. */
  confidence: z.number().min(0).max(1),
  /** One short sentence: why this intent. Shown in the conversation. */
  reason: z.string().max(400),
  /** 1, 2 or 3: which of the offered times they chose. null when they chose none of them. */
  pickedOption: z.number().int().min(1).max(3).nullable(),
  /** A time they named that is NOT one of the offered ones, as ISO 8601 with a New York offset. Otherwise null. */
  proposedStart: z.string().max(40).nullable(),
});
export type Classification = z.infer<typeof classificationSchema>;

/** Below this the assistant does not act on its own reading of the message. */
export const MIN_CONFIDENCE = 0.7;

/** The kinds of reply the assistant can send by itself. */
export type ReplyAction = "answer" | "offer_times" | "disclose_ai" | "decline_price";

/** What the agent decided to do with one prospect message. Nothing has happened yet: it is only a decision. */
export type Decision =
  | { kind: "stop"; matched: string; reason: string }
  | {
      kind: "handoff";
      reason: string;
      /** A reply for the person to edit and send. Never sent automatically. */
      suggestedBody: string | null;
      classification: Classification | null;
    }
  | {
      kind: "reply";
      action: ReplyAction;
      /** The whole email text: greeting, message and signature. */
      body: string;
      /** The times offered in the reply (ISO, UTC), to remember for when the prospect picks one. */
      offeredSlots: string[];
      /** The knowledge-base facts the answer used. */
      kbIds: string[];
      reason: string;
      classification: Classification | null;
    }
  | { kind: "book"; slotIso: string; reason: string; classification: Classification | null };

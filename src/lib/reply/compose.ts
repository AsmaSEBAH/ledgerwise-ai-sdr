// The fixed parts of every reply, written by code and not by the model. The wording of the AI
// disclosure and of the answer to a price question is a Ledgerwise rule, so it must not vary.
import { formatCallTime } from "@/lib/format";
import { greetingName } from "@/lib/write/compose";
import { SIGNATURE } from "@/lib/write/validators";

export { greetingName };

/** Required wording when a prospect asks whether they are talking to a bot (knowledge base S2). */
export const AI_DISCLOSURE =
  "I'm an AI assistant working with Sam and the Ledgerwise team. Sam reads every conversation and can join anytime.";

/** "Hi Jane," + text + signature. No stop line: that belongs to the first email. */
export function wrapReply(firstName: string | null, text: string): string {
  const greeting = firstName ? `Hi ${firstName},` : "Hi there,";
  return `${greeting}\n\n${text.trim()}\n\n${SIGNATURE}`;
}

export function formatSlotList(slotsIso: string[]): string {
  return slotsIso.map((iso) => `- ${formatCallTime(new Date(iso))}`).join("\n");
}

const PICK_ONE = "Reply with the one that suits you best and I'll book it.";

export function disclosureText(): string {
  return `${AI_DISCLOSURE} If you'd rather talk with a person, just say so and Sam will take over.`;
}

export function offerTimesText(slotsIso: string[], opening = "Happy to set up a 30-minute intro call with the Ledgerwise team."): string {
  return `${opening} Here are three times that work (New York time):\n\n${formatSlotList(slotsIso)}\n\n${PICK_ONE}`;
}

export function declinePriceText(slotsIso: string[]): string {
  return (
    "Pricing depends on each brand's setup, so it is best covered on a short intro call with the Ledgerwise team. " +
    `I can't give a number by email. Here are three times that work (New York time):\n\n${formatSlotList(slotsIso)}\n\n${PICK_ONE}`
  );
}

export function confirmBookingText(startIso: string): string {
  return `You're booked: ${formatCallTime(new Date(startIso))}. It's a 30-minute intro call with the Ledgerwise team. Looking forward to it.`;
}

export function timeNotFreeText(slotsIso: string[]): string {
  return offerTimesText(slotsIso, "Thanks. That time isn't available.");
}

/** A safe starting point for the person who takes over a conversation. Never sent by itself. */
export function suggestedDraft(kind: "out_of_office" | "wrong_person" | "other"): string {
  switch (kind) {
    case "out_of_office":
      return "Thanks for letting me know. I'll follow up when you're back.";
    case "wrong_person":
      return "Thanks for letting me know. Could you point me to the right person to speak with about your books? I'd appreciate it.";
    default:
      return "Thanks for your message. Let me check with the team and come back to you shortly.";
  }
}

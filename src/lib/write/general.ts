// The ONE general sentence of a first email ("why that matters for bookkeeping"). Pure.
//
// Code picks it from an approved list; the model does not write it (Asma's decision, Phase 6).
// Why: asked to write its own, the model either copied the prompt's example into every email or wrote
// sentences that implied things no fact said ("channels", "many", "retail"): 0 of 11 drafts passed.
// An approved sentence can never imply anything about the company, and the list gives variety.
//
// Every sentence here must be about brands in general: no company, no "you", and nothing that only
// fits some companies of its situation. A test runs each one through generalSentenceProblem().

/** What the email opens with: a dated reason to write now (by its criterion), or what the company sells. */
export type Situation = "product" | "new_channel" | "recent_funding" | "hiring_finance_ops";

export const GENERAL_SENTENCES: Record<Situation, string[]> = {
  product: [
    "For product brands, month-end usually means matching every sale, refund and payment fee to the bank.",
    "For most e-commerce brands, the slow part of month-end is matching payouts, fees and refunds to actual sales.",
    "E-commerce brands often find that payouts, fees and refunds make the monthly books slower to close than expected.",
    "For brands that sell online, clean monthly books mostly come down to matching every payout to the orders behind it.",
  ],
  new_channel: [
    "Brands that add a new sales channel often find month-end gets harder to close.",
    "For brands, each new sales channel brings its own payouts, fees and timing, so the monthly books get harder to keep clean.",
    "When brands start selling in more places, matching every payout to its sales usually becomes the slowest part of month-end.",
    "Brands that open a new sales channel often find their old bookkeeping routine no longer keeps up.",
  ],
  recent_funding: [
    "Brands that raise a round often find month-end needs more care.",
    "After a raise, brands usually need monthly numbers they can share with their board.",
    "Brands that take on investors usually need clean monthly financial statements on a set schedule.",
    "Once brands raise money, monthly financial statements tend to matter more than they did before.",
  ],
  hiring_finance_ops: [
    "Brands hiring for finance often want clean monthly books before the new person starts.",
    "When brands add finance or operations staff, a clean monthly close gives the new team a solid starting point.",
    "Brands building out a finance team usually find it easier when the monthly books are already in order.",
    "For brands adding finance staff, up-to-date monthly books make the handover much easier.",
  ],
};

/** The situation of a why-now criterion, or "product" when the email opens with what the company sells. */
export function situationOf(criterion: string | null): Situation {
  return criterion === "new_channel" || criterion === "recent_funding" || criterion === "hiring_finance_ops" ? criterion : "product";
}

/** One approved sentence for the situation, rotated by lead so neighbouring emails differ. Same lead, same sentence. */
export function pickGeneralSentence(situation: Situation, leadId: number): string {
  const list = GENERAL_SENTENCES[situation];
  return list[Math.abs(Math.trunc(leadId)) % list.length];
}

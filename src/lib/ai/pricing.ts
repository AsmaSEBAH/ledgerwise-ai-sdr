// Estimated cost of one LLM call, using the model's PAID list price (the free tier costs nothing,
// but the estimate shows what the same work would cost on a paid plan).
// Prices are USD per 1 million tokens. Check them against the provider pages before relying on them.

type Price = { inputPerMillion: number; outputPerMillion: number };

// Gemini Flash prices change on 1 Jan 2027 (source: Google AI pricing page, read 6 Dec 2026).
const GEMINI_FLASH_UNTIL_2027: Price = { inputPerMillion: 0.75, outputPerMillion: 3.75 };
const GEMINI_FLASH_FROM_2027: Price = { inputPerMillion: 1.5, outputPerMillion: 7.5 };
const GEMINI_PRICE_CHANGE = new Date("2027-01-01T00:00:00Z");

// STAND-IN: Mistral publishes no per-token price for Medium 3.5 (mistral-medium-latest, deprecated
// since 31 Oct 2026). Mistral Large 4, named as its replacement, lists $0.70 in / $2.10 out.
// We use that, so the estimate is a documented, slightly high guess rather than a made-up number.
const MISTRAL_STAND_IN: Price = { inputPerMillion: 0.7, outputPerMillion: 2.1 };

/** The price per million tokens for a model at a given time, or null if we do not know the model. */
export function priceFor(model: string, at: Date): Price | null {
  if (model.startsWith("gemini-")) {
    return at < GEMINI_PRICE_CHANGE ? GEMINI_FLASH_UNTIL_2027 : GEMINI_FLASH_FROM_2027;
  }
  if (model.startsWith("mistral-") || model.startsWith("magistral-") || model.startsWith("ministral-")) {
    return MISTRAL_STAND_IN;
  }
  return null;
}

/** Estimated cost in USD, or null when the token counts or the model price are unknown. */
export function estimateCostUsd(
  model: string,
  inputTokens: number | null | undefined,
  outputTokens: number | null | undefined,
  at: Date = new Date(),
): number | null {
  const price = priceFor(model, at);
  if (!price || inputTokens == null || outputTokens == null) return null;
  return (inputTokens * price.inputPerMillion + outputTokens * price.outputPerMillion) / 1_000_000;
}

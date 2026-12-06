import { createGoogle } from "@ai-sdk/google";
import { createMistral } from "@ai-sdk/mistral";
import type { ModelRef } from "./run-chain";

// The models we use, in the order we try them. Mistral first (free plan, strongest chat model the
// key can use); Gemini Flash when Mistral errors or is rate limited. If a Gemini model name stops
// working, the next one in the list is tried.
// Note: mistral-medium-latest is Mistral Medium 3.5, deprecated since 31 Oct 2026 but served
// until 30 Apr 2027. Changing the string below is the only change needed to move to a newer model.
export const MODEL_CHAIN: ModelRef[] = [
  { provider: "mistral", model: "mistral-medium-latest" },
  { provider: "google", model: "gemini-3.8-flash" },
  { provider: "google", model: "gemini-3.6-flash" },
];

export function getModelChain(): ModelRef[] {
  return MODEL_CHAIN;
}

// Keys are read here, at call time, never at import time (so `next build` needs no keys).
// Both providers send the key in a request header, never in the URL.
export function getLanguageModel(ref: ModelRef) {
  if (ref.provider === "mistral") {
    return createMistral({ apiKey: process.env.MISTRAL_API_KEY })(ref.model);
  }
  return createGoogle({ apiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY })(ref.model);
}

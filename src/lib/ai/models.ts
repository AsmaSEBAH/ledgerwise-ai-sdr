import { createGoogle } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { createMistral } from "@ai-sdk/mistral";
import type { ModelRef } from "./run-chain";

// The models we use, in the order we try them.
//
// Mistral is NOT in the chain any more: its Free plan has no API access (pay-as-you-go only), which
// is why every call returned 402. The code is kept, so using it again is one line: put MISTRAL
// back at the start of GEMINI_CHAIN.
const MISTRAL: ModelRef = { provider: "mistral", model: "mistral-medium-latest" };

// Gemini, strongest first. If one model's free quota is used up or its name stops working, the
// next one is tried. These four are used for every task, including reading web pages.
const GEMINI_CHAIN: ModelRef[] = [
  { provider: "google", model: "gemini-3.8-flash" },
  { provider: "google", model: "gemini-3.6-flash" },
  { provider: "google", model: "gemini-3.5-flash-lite" },
  { provider: "google", model: "gemini-3.1-flash-lite" },
];

// Groq's free plan allows about 8,000 tokens per minute. That is enough for a short email or a
// reply (a few hundred tokens), and far too small for reading web pages. So Groq is added at the
// END of the chain, and only for short tasks.
const GROQ_SHORT_TASKS: ModelRef = { provider: "groq", model: "openai/gpt-oss-120b" };

/**
 * "long": reads web pages or many search results (research, qualification).
 * "short": a few hundred tokens in and out (drafting an email, classifying or writing a reply).
 */
export type TaskSize = "long" | "short";

export function getModelChain(size: TaskSize = "long"): ModelRef[] {
  return size === "short" ? [...GEMINI_CHAIN, GROQ_SHORT_TASKS] : GEMINI_CHAIN;
}

// Exported so `npm run check:keys` can still test Mistral if it is ever put back into a chain.
export { MISTRAL };

// Keys are read here, at call time, never at import time (so `next build` needs no keys).
// Every provider sends the key in a request header, never in the URL.
export function getLanguageModel(ref: ModelRef) {
  if (ref.provider === "mistral") {
    return createMistral({ apiKey: process.env.MISTRAL_API_KEY })(ref.model);
  }
  if (ref.provider === "groq") {
    return createGroq({ apiKey: process.env.GROQ_API_KEY })(ref.model);
  }
  return createGoogle({ apiKey: process.env.GOOGLE_GENERATIVE_AI_API_KEY })(ref.model);
}

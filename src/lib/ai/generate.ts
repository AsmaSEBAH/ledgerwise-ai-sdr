import "server-only";
import { generateText, Output } from "ai";
import type { z } from "zod";
import { getDb } from "@/lib/db";
import { llmCalls } from "@/lib/db/schema";
import { hideSecrets } from "@/lib/secrets";
import { getLanguageModel, getModelChain, type TaskSize } from "./models";
import { mistralSpacer } from "./mistral-queue";
import { estimateCostUsd } from "./pricing";
import { runWithFallback, type AttemptRecord, type ModelRef } from "./run-chain";
import { UNTRUSTED_RULE } from "./untrusted";

// How long one request may take before the next model is tried. Reading web pages is slow; a
// reply or an email takes 1-4 s, so a model that is silent after 15 s is hanging (free tiers do).
const LONG_REQUEST_TIMEOUT_MS = 90_000;
const SHORT_REQUEST_TIMEOUT_MS = 15_000;

/** Where each attempt is logged. The default writes to the llm_calls table. */
export type CallRecorder = (entry: AttemptRecord) => void | Promise<void>;

export type GenerateOptions<S extends z.ZodType> = {
  /** What the call is for, e.g. "extract_evidence". Saved in llm_calls. */
  purpose: string;
  /** The shape of the answer. The output is always checked against it. */
  schema: S;
  instructions: string;
  prompt: string;
  companyId?: number;
  threadId?: number;
  /**
   * "long" (the default) may read web pages, so it never uses Groq (its free plan allows only about
   * 8,000 tokens a minute). "short" tasks are a few hundred tokens: drafting and replying.
   */
  size?: TaskSize;
  /** Extraction and judging want the same answer every time, so the default is 0. */
  temperature?: number;
  /** Only for tests and scripts. Normally the chain from models.ts is used. */
  chain?: ModelRef[];
  /** Only for the evaluation, which must not write to the database. Default: the llm_calls table. */
  recorder?: CallRecorder;
  /**
   * For a person waiting on a web page: when (Date.now() time) the answer is needed by. After it,
   * the call fails with "ran out of time" instead of being killed by the host (Vercel: 60 s).
   * Scripts leave it out and may wait out rate limits.
   */
  deadlineAt?: number;
};

/** Every attempt, good or bad, becomes one row in llm_calls. A logging problem never breaks the call. */
async function recordInDatabase(purpose: string, ids: { companyId?: number; threadId?: number }, entry: AttemptRecord) {
  try {
    await getDb()
      .insert(llmCalls)
      .values({
        purpose,
        provider: entry.ref.provider,
        model: entry.ref.model,
        inputTokens: entry.inputTokens,
        outputTokens: entry.outputTokens,
        latencyMs: entry.latencyMs,
        estimatedCostUsd: estimateCostUsd(entry.ref.model, entry.inputTokens, entry.outputTokens),
        ok: entry.ok,
        error: entry.error ? hideSecrets(entry.error) : null,
        companyId: ids.companyId ?? null,
        threadId: ids.threadId ?? null,
      });
  } catch (error) {
    console.warn("Could not save the AI call log:", hideSecrets(String(error)).slice(0, 200));
  }
}

/** Provider-specific settings. Each keeps the model fast and cheap: our tasks need little reasoning. */
type ProviderOptions = NonNullable<Parameters<typeof generateText>[0]["providerOptions"]>;

function providerOptionsFor(ref: ModelRef): ProviderOptions | undefined {
  if (ref.provider === "google") return { google: { thinkingConfig: { thinkingLevel: "low" } } };
  if (ref.provider === "groq") return { groq: { reasoningEffort: "low" } };
  return undefined;
}

/**
 * The ONLY way the rest of the app calls an LLM.
 * It asks for structured output, checks it with the Zod schema, retries, falls back to the next
 * model, respects Mistral's 1-request-per-second limit and logs every attempt.
 */
export async function generateStructured<S extends z.ZodType>(
  options: GenerateOptions<S>,
): Promise<z.infer<S>> {
  const { purpose, schema, instructions, prompt, companyId, threadId, temperature = 0, deadlineAt } = options;
  const attemptTimeoutMs = options.size === "short" ? SHORT_REQUEST_TIMEOUT_MS : LONG_REQUEST_TIMEOUT_MS;
  const recorder: CallRecorder = options.recorder ?? ((entry) => recordInDatabase(purpose, { companyId, threadId }, entry));

  return runWithFallback<z.infer<S>>({
    chain: options.chain ?? getModelChain(options.size ?? "long"),
    record: async (entry) => {
      await recorder(entry);
    },
    deadlineAt,
    attempt: async (ref, remainingMs) => {
      if (ref.provider === "mistral") await mistralSpacer.waitForTurn();

      const result = await generateText({
        model: getLanguageModel(ref),
        // Prompts may contain web text, so every call carries the "this is data" rule.
        instructions: `${instructions}\n\n${UNTRUSTED_RULE}`,
        prompt,
        output: Output.object({ schema }),
        temperature,
        // Our own loop does the retrying, so that every real request is logged.
        maxRetries: 0,
        abortSignal: AbortSignal.timeout(Math.min(attemptTimeoutMs, remainingMs ?? attemptTimeoutMs)),
        providerOptions: providerOptionsFor(ref),
      });

      // Reading `output` throws if the model's answer did not match the schema.
      const value = result.output as z.infer<S>;
      return {
        value,
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
      };
    },
  });
}

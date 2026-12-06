import "server-only";
import { generateText, Output } from "ai";
import type { z } from "zod";
import { getDb } from "@/lib/db";
import { llmCalls } from "@/lib/db/schema";
import { hideSecrets } from "@/lib/secrets";
import { getLanguageModel, getModelChain } from "./models";
import { mistralSpacer } from "./mistral-queue";
import { estimateCostUsd } from "./pricing";
import { runWithFallback, type AttemptRecord, type ModelRef } from "./run-chain";
import { UNTRUSTED_RULE } from "./untrusted";

const REQUEST_TIMEOUT_MS = 90_000;

export type GenerateOptions<S extends z.ZodType> = {
  /** What the call is for, e.g. "extract_evidence". Saved in llm_calls. */
  purpose: string;
  /** The shape of the answer. The output is always checked against it. */
  schema: S;
  instructions: string;
  prompt: string;
  companyId?: number;
  /** Extraction and judging want the same answer every time, so the default is 0. */
  temperature?: number;
  /** Only for tests and scripts. Normally the chain from models.ts is used. */
  chain?: ModelRef[];
};

/** Every attempt, good or bad, becomes one row in llm_calls. A logging problem never breaks the call. */
async function recordCall(purpose: string, companyId: number | undefined, entry: AttemptRecord) {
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
        companyId: companyId ?? null,
      });
  } catch (error) {
    console.warn("Could not save the AI call log:", hideSecrets(String(error)).slice(0, 200));
  }
}

/**
 * The ONLY way the rest of the app calls an LLM.
 * It asks for structured output, checks it with the Zod schema, retries, falls back to the next
 * model, respects Mistral's 1-request-per-second limit and logs every attempt.
 */
export async function generateStructured<S extends z.ZodType>(
  options: GenerateOptions<S>,
): Promise<z.infer<S>> {
  const { purpose, schema, instructions, prompt, companyId, temperature = 0 } = options;

  return runWithFallback<z.infer<S>>({
    chain: options.chain ?? getModelChain(),
    record: (entry) => recordCall(purpose, companyId, entry),
    attempt: async (ref) => {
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
        abortSignal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        providerOptions:
          ref.provider === "google"
            ? // Low thinking keeps Gemini fast and cheap; these tasks do not need deep reasoning.
              { google: { thinkingConfig: { thinkingLevel: "low" } } }
            : undefined,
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

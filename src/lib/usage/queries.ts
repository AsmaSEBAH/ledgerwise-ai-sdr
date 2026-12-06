import "server-only";
import { and, eq, gte, sql } from "drizzle-orm";
import { requireSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { llmCalls, tavilyCache } from "@/lib/db/schema";
import { monthLabelNewYork, startOfMonthNewYork, tavilyCreditsUsed } from "./summary";

// Usage and cost for the current month, read from what the app already records: one `llm_calls` row per
// AI call, and `tavily_cache` for web research. Nothing is estimated here except the cost, which was
// worked out for each call when it happened (see src/lib/ai/pricing.ts).

export type ModelUsage = { model: string; calls: number; failed: number; inputTokens: number; outputTokens: number; costUsd: number };

export type Usage = {
  monthLabel: string;
  calls: number;
  /** Calls that got no answer (a busy or out-of-quota service). They cost nothing. */
  failed: number;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  /** Answered calls whose model has no price on file, so they are not in the cost. */
  unpricedCalls: number;
  byModel: ModelUsage[];
  tavilyCredits: number;
  tavilySearches: number;
  tavilyPagesRead: number;
};

export async function getUsage(now: Date = new Date()): Promise<Usage> {
  await requireSession();
  const db = getDb();
  const since = startOfMonthNewYork(now);

  // Sums come back from Postgres as text when they could overflow an integer, so they are cast to float.
  const totals = sql<number>`coalesce(sum(${llmCalls.inputTokens}), 0)::float`;
  const outputs = sql<number>`coalesce(sum(${llmCalls.outputTokens}), 0)::float`;
  const cost = sql<number>`coalesce(sum(${llmCalls.estimatedCostUsd}), 0)::float`;
  const failed = sql<number>`count(*) filter (where not ${llmCalls.ok})::int`;

  const byModel = await db
    .select({ model: llmCalls.model, calls: sql<number>`count(*)::int`, failed, inputTokens: totals, outputTokens: outputs, costUsd: cost })
    .from(llmCalls)
    .where(gte(llmCalls.createdAt, since))
    .groupBy(llmCalls.model)
    .orderBy(sql`count(*) desc`);

  const [unpriced] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(llmCalls)
    .where(and(gte(llmCalls.createdAt, since), eq(llmCalls.ok, true), sql`${llmCalls.estimatedCostUsd} is null`));

  const [searches] = await db
    .select({ credits: sql<number>`coalesce(sum(${tavilyCache.credits}), 0)::float`, n: sql<number>`count(*)::int` })
    .from(tavilyCache)
    .where(and(gte(tavilyCache.createdAt, since), eq(tavilyCache.endpoint, "search")));
  const [pages] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(tavilyCache)
    .where(and(gte(tavilyCache.createdAt, since), eq(tavilyCache.endpoint, "extract"), sql`${tavilyCache.response} ->> 'ok' = 'true'`));

  const sum = (pick: (row: ModelUsage) => number) => byModel.reduce((total, row) => total + pick(row), 0);
  return {
    monthLabel: monthLabelNewYork(now),
    calls: sum((row) => row.calls),
    failed: sum((row) => row.failed),
    inputTokens: sum((row) => row.inputTokens),
    outputTokens: sum((row) => row.outputTokens),
    costUsd: sum((row) => row.costUsd),
    unpricedCalls: unpriced?.n ?? 0,
    byModel,
    tavilyCredits: tavilyCreditsUsed(searches?.credits ?? 0, pages?.n ?? 0),
    tavilySearches: searches?.n ?? 0,
    tavilyPagesRead: pages?.n ?? 0,
  };
}

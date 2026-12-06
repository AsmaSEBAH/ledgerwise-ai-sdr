import "server-only";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db";
import { tavilyCache } from "@/lib/db/schema";
import { hideSecrets } from "@/lib/secrets";

// Tavily client with a database cache. Every answer is saved (key = the query and its options,
// or the page URL), so running the research again never spends credits twice for the same thing.
// The key travels in the Authorization header, never in the URL.

const API = "https://api.tavily.com";
const TIMEOUT_MS = 60_000;

/** Counters for the run summary. Credits are counted only for answers that were not cached. */
export const tavilyStats = { searches: 0, extracts: 0, cacheHits: 0, credits: 0 };

export class TavilyError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "TavilyError";
  }
}

/** Errors that will hit every following call too (bad key, plan limit): the run should stop. */
export function isTavilyFatal(error: unknown): boolean {
  return error instanceof TavilyError && [401, 432, 433].includes(error.status);
}

async function post(path: "search" | "extract", body: Record<string, unknown>): Promise<unknown> {
  const key = process.env.TAVILY_API_KEY;
  if (!key) throw new TavilyError(401, "TAVILY_API_KEY is not set");

  for (let attempt = 0; ; attempt++) {
    const response = await fetch(`${API}/${path}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const text = await response.text();
    if (response.ok) return JSON.parse(text) as unknown;

    // Too many requests or a server problem: wait and try again, twice at most.
    const retryable = response.status === 429 || response.status >= 500;
    if (retryable && attempt < 2) {
      const retryAfter = Number(response.headers.get("retry-after"));
      const waitMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 2000 * (attempt + 1);
      await new Promise((resolve) => setTimeout(resolve, Math.min(waitMs, 30_000)));
      continue;
    }
    const message = hideSecrets(text).replace(/\s+/g, " ").trim().slice(0, 200);
    throw new TavilyError(response.status, `Tavily ${path} failed (HTTP ${response.status}): ${message}`);
  }
}

async function readCache(endpoint: "search" | "extract", cacheKey: string): Promise<unknown | undefined> {
  const [row] = await getDb()
    .select({ response: tavilyCache.response })
    .from(tavilyCache)
    .where(and(eq(tavilyCache.endpoint, endpoint), eq(tavilyCache.cacheKey, cacheKey)))
    .limit(1);
  return row?.response;
}

async function writeCache(endpoint: "search" | "extract", cacheKey: string, response: unknown, credits: number) {
  await getDb().insert(tavilyCache).values({ endpoint, cacheKey, response, credits }).onConflictDoNothing();
}

// ---------- Search ----------

export type SearchOptions = {
  query: string;
  topic?: "general" | "news";
  timeRange?: "week" | "month" | "year";
  /** Only results published after this date (YYYY-MM-DD). */
  startDate?: string;
  includeDomains?: string[];
  /** At most 20 (Tavily's limit). A basic search costs 1 credit whatever the number. */
  maxResults?: number;
  /** Also return each result page's full text (no extra credits, per the Tavily docs). */
  rawText?: boolean;
};

export type TavilyHit = {
  title: string;
  url: string;
  content: string;
  rawContent: string | null;
  publishedDate: string | null;
};

const searchResponseSchema = z.object({
  results: z.array(
    z.object({
      title: z.string().nullish(),
      url: z.string(),
      content: z.string().nullish(),
      raw_content: z.string().nullish(),
      published_date: z.string().nullish(),
    }),
  ),
  usage: z.object({ credits: z.number().optional() }).nullish(),
});

export async function tavilySearch(options: SearchOptions): Promise<TavilyHit[]> {
  const body = {
    query: options.query,
    search_depth: "basic", // 1 credit ("advanced" costs 2); set explicitly so nothing upgrades it
    topic: options.topic ?? "general",
    max_results: options.maxResults ?? 10,
    ...(options.timeRange ? { time_range: options.timeRange } : {}),
    ...(options.startDate ? { start_date: options.startDate } : {}),
    ...(options.includeDomains?.length ? { include_domains: [...options.includeDomains].sort() } : {}),
    ...(options.rawText ? { include_raw_content: "text" } : {}),
    include_usage: true,
  };
  // The request body without volatile parts is the cache key: same question, same answer.
  const cacheKey = JSON.stringify(body);

  let response = await readCache("search", cacheKey);
  if (response === undefined) {
    response = await post("search", body);
    const credits = searchResponseSchema.safeParse(response).data?.usage?.credits ?? 1;
    await writeCache("search", cacheKey, response, credits);
    tavilyStats.searches += 1;
    tavilyStats.credits += credits;
  } else {
    tavilyStats.cacheHits += 1;
  }

  return searchResponseSchema.parse(response).results.map((hit) => ({
    title: hit.title ?? "",
    url: hit.url,
    content: hit.content ?? "",
    rawContent: hit.raw_content ?? null,
    publishedDate: hit.published_date ?? null,
  }));
}

// ---------- Extract ----------

export type ExtractOutcome = { ok: true; text: string } | { ok: false; error: string };

const extractResponseSchema = z.object({
  results: z.array(z.object({ url: z.string(), raw_content: z.string().nullish() })).default([]),
  failed_results: z.array(z.object({ url: z.string(), error: z.string().nullish() })).default([]),
});

/** Same page, written slightly differently (trailing slash, #fragment, upper case host). */
function sameUrl(a: string, b: string): boolean {
  const clean = (url: string) => url.replace(/#.*$/, "").replace(/\/+$/, "").toLowerCase();
  return clean(a) === clean(b);
}

/**
 * The text of each page (format "text"). Each URL is cached on its own, failures too, so a
 * broken page is never paid for twice. Basic extract costs 1 credit per 5 successful pages and
 * nothing for failed ones.
 */
export async function tavilyExtract(urls: string[]): Promise<Map<string, ExtractOutcome>> {
  const outcomes = new Map<string, ExtractOutcome>();
  const missing: string[] = [];
  for (const url of urls) {
    const cached = await readCache("extract", url);
    if (cached === undefined) missing.push(url);
    else {
      outcomes.set(url, cached as ExtractOutcome);
      tavilyStats.cacheHits += 1;
    }
  }
  if (missing.length === 0) return outcomes;

  const response = extractResponseSchema.parse(
    await post("extract", { urls: missing, extract_depth: "basic", format: "text", timeout: 30, include_usage: true }),
  );
  tavilyStats.extracts += 1;

  for (const url of missing) {
    const found = response.results.find((result) => sameUrl(result.url, url));
    const failed = response.failed_results.find((result) => sameUrl(result.url, url));
    const outcome: ExtractOutcome =
      found?.raw_content && found.raw_content.trim()
        ? { ok: true, text: found.raw_content }
        : { ok: false, error: failed?.error || "no text returned" };
    if (outcome.ok) tavilyStats.credits += 0.2; // 1 credit per 5 successful pages
    outcomes.set(url, outcome);
    await writeCache("extract", url, outcome, 0);
  }
  return outcomes;
}

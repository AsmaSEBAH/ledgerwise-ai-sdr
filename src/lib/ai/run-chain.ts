// The retry and fallback rules for LLM calls, with no database and no AI SDK in this file,
// so they can be tested with fakes.
//
//   For each model in the chain (Mistral first, then Gemini):
//     - network trouble, timeouts, 5xx errors and invalid output: try again, up to 2 more times,
//       waiting 1 s and then 3 s;
//     - a 429 ("too many requests") or any other 4xx: go to the next model straight away.
//   Rate limits (429), learned from the first real run on free tiers:
//     - "daily quota used up": that model is skipped for an hour (it would fail all day);
//     - "too many requests this minute": if EVERY model failed and at least one only asked us to
//       slow down, wait as long as it asked (at most about a minute), then go through the chain
//       one more time.
//   Every attempt is recorded (one row in llm_calls), successful or not.

export type Provider = "mistral" | "google" | "groq";
export type ModelRef = { provider: Provider; model: string };

export type AttemptSuccess<T> = { value: T; inputTokens?: number; outputTokens?: number };

export type AttemptRecord = {
  ref: ModelRef;
  ok: boolean;
  latencyMs: number;
  inputTokens?: number;
  outputTokens?: number;
  error?: string;
};

export const DEFAULT_BACKOFF_MS = [1000, 3000];

export type ErrorAction = "retry" | "next_model";

function statusOf(error: unknown): number | undefined {
  const status = (error as { statusCode?: unknown } | null)?.statusCode;
  return typeof status === "number" ? status : undefined;
}

/** Decides what to do after a failed attempt. Works on any error that carries a `statusCode`. */
export function classifyError(error: unknown): ErrorAction {
  const status = statusOf(error);
  if (status !== undefined) {
    if (status === 408 || status >= 500) return "retry";
    return "next_model"; // 429, 400, 401, 403, 404 ...
  }
  // No HTTP status: a network error, a timeout, or output that did not match the schema.
  return "retry";
}

// 401 (bad key), 402 (no subscription) and 403 (not allowed) mean the ACCOUNT has a problem, so
// trying again on the next call would fail the same way and only fill the log with failures.
// A provider that returns one of these is skipped for a while.
const ACCOUNT_PROBLEM_STATUSES = [401, 402, 403];
export const PROVIDER_PAUSE_MS = 10 * 60 * 1000;
export const DAILY_LIMIT_PAUSE_MS = 60 * 60 * 1000;

export function isAccountProblem(error: unknown): boolean {
  const status = statusOf(error);
  return status !== undefined && ACCOUNT_PROBLEM_STATUSES.includes(status);
}

export const DEFAULT_RATE_LIMIT_WAIT_MS = 30_000;
export const MAX_RATE_LIMIT_WAIT_MS = 65_000;

export type RateLimit = { daily: boolean; waitMs: number };

/** How long the provider asked us to wait, in ms, or null when the text does not say. */
function askedToWaitMs(details: string): number | null {
  // Gemini: "Please retry in 37.4s" or "retryDelay": "37s".
  const gemini = /retry in (\d+(?:\.\d+)?)\s*s/i.exec(details) ?? /"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/.exec(details);
  if (gemini) return Math.ceil(Number(gemini[1]) * 1000);
  // Groq: "Please try again in 3.75s", "in 450ms" or "in 14m22.5s".
  const groq = /try again in (?:(\d+)m(?!s))?(?:(\d+(?:\.\d+)?)(ms|s))?/i.exec(details);
  if (groq && (groq[1] || groq[2])) {
    const minutes = Number(groq[1] ?? 0);
    const amount = Number(groq[2] ?? 0);
    return Math.ceil(minutes * 60_000 + (groq[3]?.toLowerCase() === "ms" ? amount : amount * 1000));
  }
  return null;
}

/**
 * For a 429: is it a daily quota (no point retrying today) or a per-minute limit, and how long did
 * the provider ask us to wait? Gemini writes "Please retry in 37.4s" in its message, and a quota id
 * such as "GenerateRequestsPerDayPerProjectPerModel-FreeTier" in the response body. Groq writes
 * "on tokens per minute (TPM) ... Please try again in 3.75s" (or "tokens per day (TPD)").
 */
export function rateLimitOf(error: unknown): RateLimit | null {
  if (statusOf(error) !== 429) return null;
  const body = (error as { responseBody?: unknown }).responseBody;
  const details = `${error instanceof Error ? error.message : String(error)} ${typeof body === "string" ? body : ""}`;
  return {
    daily: /PerDay|per day|\((?:TPD|RPD)\)/i.test(details),
    waitMs: askedToWaitMs(details) ?? DEFAULT_RATE_LIMIT_WAIT_MS,
  };
}

/** Remembers which providers or models to skip for a while, and why. Keys are provider or model names. */
export class Pauses {
  private entries = new Map<string, { until: number; reason: string }>();

  pause(key: string, now: number, ms: number, reason: string) {
    this.entries.set(key, { until: now + ms, reason });
  }

  /** Why this provider or model is skipped right now, or null if it is not. */
  reasonToSkip(key: string, now: number): string | null {
    const entry = this.entries.get(key);
    return entry && entry.until > now ? entry.reason : null;
  }
}

/** One shared list for the whole process. */
export const sharedPauses = new Pauses();

/** The error text saved in llm_calls: long enough to keep a quota's name, limit and wait time. */
export function errorMessage(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.replace(/\s+/g, " ").trim().slice(0, 600);
}

/** A short version for the final error, so one line can list every model. */
function shortReason(error: unknown): string {
  const limit = rateLimitOf(error);
  if (limit?.daily) return "rate limit: the daily free quota is used up";
  if (limit) return `rate limit: too many requests (asked to wait ${Math.round(limit.waitMs / 1000)} s)`;
  return errorMessage(error).slice(0, 200);
}

export class AllModelsFailedError extends Error {
  constructor(readonly failures: string[]) {
    super(`The AI models could not answer. ${failures.join(" | ")}`);
    this.name = "AllModelsFailedError";
  }
}

export async function runWithFallback<T>(options: {
  chain: ModelRef[];
  /** One real request to one model. Throws on failure. */
  attempt: (ref: ModelRef) => Promise<AttemptSuccess<T>>;
  record: (entry: AttemptRecord) => Promise<void>;
  sleep?: (ms: number) => Promise<void>;
  backoffMs?: number[];
  now?: () => number;
  pauses?: Pauses;
}): Promise<T> {
  const {
    chain,
    attempt,
    record,
    sleep = (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
    backoffMs = DEFAULT_BACKOFF_MS,
    now = () => Date.now(),
    pauses = sharedPauses,
  } = options;
  let failures: string[] = [];

  for (let round = 1; round <= 2; round++) {
    failures = [];
    let waitMs: number | null = null; // set when a model only asked us to slow down

    for (const ref of chain) {
      const skip = pauses.reasonToSkip(ref.provider, now()) ?? pauses.reasonToSkip(ref.model, now());
      if (skip) {
        failures.push(`${ref.model}: skipped (${skip})`);
        continue;
      }
      for (let tryNumber = 0; tryNumber <= backoffMs.length; tryNumber++) {
        const startedAt = now();
        try {
          const result = await attempt(ref);
          await record({
            ref,
            ok: true,
            latencyMs: now() - startedAt,
            inputTokens: result.inputTokens,
            outputTokens: result.outputTokens,
          });
          return result.value;
        } catch (error) {
          await record({ ref, ok: false, latencyMs: now() - startedAt, error: errorMessage(error) });
          if (isAccountProblem(error)) {
            pauses.pause(ref.provider, now(), PROVIDER_PAUSE_MS, `the ${ref.provider} account was refused a few minutes ago`);
          }
          const limit = rateLimitOf(error);
          if (limit?.daily) pauses.pause(ref.model, now(), DAILY_LIMIT_PAUSE_MS, "its daily free quota is used up");
          else if (limit && limit.waitMs <= MAX_RATE_LIMIT_WAIT_MS) waitMs = Math.min(waitMs ?? limit.waitMs, limit.waitMs);

          if (classifyError(error) === "next_model" || tryNumber === backoffMs.length) {
            failures.push(`${ref.model}: ${shortReason(error)}`);
            break;
          }
          await sleep(backoffMs[tryNumber]);
        }
      }
    }

    if (waitMs === null || round === 2) break;
    // Every model failed, but one only asked us to slow down: wait as asked, then one more round.
    await sleep(waitMs + 1000);
  }
  throw new AllModelsFailedError(failures);
}

// The retry and fallback rules for LLM calls, with no database and no AI SDK in this file,
// so they can be tested with fakes.
//
//   For each model in the chain (Mistral first, then Gemini):
//     - network trouble, timeouts, 5xx errors and invalid output: try again, up to 2 more times,
//       waiting 1 s and then 3 s;
//     - a 429 ("too many requests") or any other 4xx: go to the next model straight away.
//   - a model that does not answer in time is NOT asked again: a hanging model rarely recovers within
//     seconds, so the next model is tried and the slow one is skipped for a few minutes;
//   - a request that has a deadline (a web page waiting for the answer) never starts an attempt or a
//     wait that cannot finish before it. Vercel kills a function after 60 s; a clear "ran out of time"
//     error, which the callers turn into "a person should handle this", is better than a blank 504.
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

/** A request that was cut off because the model did not answer in time (AbortSignal.timeout). */
export function isTimeout(error: unknown): boolean {
  const name = (error as { name?: unknown } | null)?.name;
  return name === "TimeoutError" || /aborted due to timeout|timed out/i.test(error instanceof Error ? error.message : String(error));
}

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
  if (isTimeout(error)) return "next_model";
  // No HTTP status: a network error or output that did not match the schema.
  return "retry";
}

// 401 (bad key), 402 (no subscription) and 403 (not allowed) mean the ACCOUNT has a problem, so
// trying again on the next call would fail the same way and only fill the log with failures.
// A provider that returns one of these is skipped for a while.
const ACCOUNT_PROBLEM_STATUSES = [401, 402, 403];
export const PROVIDER_PAUSE_MS = 10 * 60 * 1000;
export const DAILY_LIMIT_PAUSE_MS = 60 * 60 * 1000;
export const TIMEOUT_PAUSE_MS = 5 * 60 * 1000;
/** Vercel stops a page or route after 60 s (maxDuration), so a web request asks the models for at most this long and keeps the rest for saving. */
export const WEB_REQUEST_BUDGET_MS = 45_000;
/** Less time than this is not worth starting an attempt for: it would be cut off before it could answer. */
export const MIN_ATTEMPT_MS = 2000;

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
  private entries = new Map<string, { until: number; reason: string; dailyQuota: boolean }>();

  /** `dailyQuota`: the pause is there because the model's free quota for the day is used up. */
  pause(key: string, now: number, ms: number, reason: string, dailyQuota = false) {
    this.entries.set(key, { until: now + ms, reason, dailyQuota });
  }

  /** Why this provider or model is skipped right now, or null if it is not. */
  reasonToSkip(key: string, now: number): string | null {
    const entry = this.entries.get(key);
    return entry && entry.until > now ? entry.reason : null;
  }

  /** Is this model skipped right now because its daily quota is used up? */
  isDailyQuotaPause(key: string, now: number): boolean {
    const entry = this.entries.get(key);
    return Boolean(entry && entry.until > now && entry.dailyQuota);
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
  /**
   * @param dailyQuotaUsedUp true when EVERY model in the chain failed because its free quota for the
   *   day is used up. Nothing will work again until the quotas reset, so a long run should stop.
   */
  constructor(
    readonly failures: string[],
    readonly dailyQuotaUsedUp = false,
  ) {
    super(`The AI models could not answer. ${failures.join(" | ")}`);
    this.name = "AllModelsFailedError";
  }
}

/** True when every model has used up its free quota for the day (see AllModelsFailedError). */
export function isDailyQuotaUsedUp(error: unknown): boolean {
  return error instanceof AllModelsFailedError && error.dailyQuotaUsedUp;
}

export async function runWithFallback<T>(options: {
  chain: ModelRef[];
  /** One real request to one model. Throws on failure. `remainingMs` is the time left before the deadline (null: no deadline). */
  attempt: (ref: ModelRef, remainingMs: number | null) => Promise<AttemptSuccess<T>>;
  record: (entry: AttemptRecord) => Promise<void>;
  sleep?: (ms: number) => Promise<void>;
  backoffMs?: number[];
  now?: () => number;
  pauses?: Pauses;
  /** When the answer is needed by (on the `now` clock). Nothing is started that cannot finish before it. */
  deadlineAt?: number;
}): Promise<T> {
  const {
    chain,
    attempt,
    record,
    sleep = (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
    backoffMs = DEFAULT_BACKOFF_MS,
    now = () => Date.now(),
    pauses = sharedPauses,
    deadlineAt,
  } = options;
  const timeLeft = () => (deadlineAt === undefined ? null : deadlineAt - now());
  /** Is there still room for a wait of `waitMs` followed by a useful attempt? */
  const hasTimeAfter = (waitMs: number) => {
    const left = timeLeft();
    return left === null || left - waitMs >= MIN_ATTEMPT_MS;
  };
  let failures: string[] = [];
  let dailyQuotaModels = 0; // models of the last round that failed (or were skipped) on their daily quota

  for (let round = 1; round <= 2; round++) {
    failures = [];
    dailyQuotaModels = 0;
    let waitMs: number | null = null; // set when a model only asked us to slow down
    let outOfTime = false;

    for (const ref of chain) {
      const skip = pauses.reasonToSkip(ref.provider, now()) ?? pauses.reasonToSkip(ref.model, now());
      if (skip) {
        if (pauses.isDailyQuotaPause(ref.model, now())) dailyQuotaModels += 1;
        failures.push(`${ref.model}: skipped (${skip})`);
        continue;
      }
      for (let tryNumber = 0; tryNumber <= backoffMs.length; tryNumber++) {
        if (!hasTimeAfter(0)) {
          outOfTime = true;
          break;
        }
        const startedAt = now();
        try {
          const result = await attempt(ref, timeLeft());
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
          // A model that hangs would hang for the next request too: skip it for a few minutes.
          if (isTimeout(error)) pauses.pause(ref.model, now(), TIMEOUT_PAUSE_MS, "it did not answer in time a moment ago");
          const limit = rateLimitOf(error);
          if (limit?.daily) {
            pauses.pause(ref.model, now(), DAILY_LIMIT_PAUSE_MS, "its daily free quota is used up", true);
            dailyQuotaModels += 1;
          } else if (limit && limit.waitMs <= MAX_RATE_LIMIT_WAIT_MS) waitMs = Math.min(waitMs ?? limit.waitMs, limit.waitMs);

          if (classifyError(error) === "next_model" || tryNumber === backoffMs.length) {
            failures.push(`${ref.model}: ${shortReason(error)}`);
            break;
          }
          if (!hasTimeAfter(backoffMs[tryNumber])) {
            failures.push(`${ref.model}: ${shortReason(error)}`);
            outOfTime = true;
            break;
          }
          await sleep(backoffMs[tryNumber]);
        }
      }
      if (outOfTime) break;
    }

    if (outOfTime) {
      failures.push("no time left to try again");
      break;
    }
    if (waitMs === null || round === 2) break;
    // Every model failed, but one only asked us to slow down: wait as asked, then one more round,
    // unless the deadline would pass first.
    if (!hasTimeAfter(waitMs + 1000)) {
      failures.push("the rate limit would not clear before the deadline");
      break;
    }
    await sleep(waitMs + 1000);
  }
  throw new AllModelsFailedError(failures, chain.length > 0 && dailyQuotaModels === chain.length);
}

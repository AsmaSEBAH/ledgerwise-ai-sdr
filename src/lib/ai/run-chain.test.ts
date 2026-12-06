import { describe, expect, it } from "vitest";
import {
  AllModelsFailedError,
  classifyError,
  DAILY_LIMIT_PAUSE_MS,
  DEFAULT_RATE_LIMIT_WAIT_MS,
  isAccountProblem,
  isDailyQuotaUsedUp,
  isTimeout,
  MIN_ATTEMPT_MS,
  Pauses,
  PROVIDER_PAUSE_MS,
  rateLimitOf,
  runWithFallback,
  TIMEOUT_PAUSE_MS,
  type AttemptRecord,
  type ModelRef,
} from "./run-chain";

const MISTRAL: ModelRef = { provider: "mistral", model: "mistral-medium-latest" };
const GEMINI: ModelRef = { provider: "google", model: "gemini-3.8-flash" };
const GEMINI_OLD: ModelRef = { provider: "google", model: "gemini-3.6-flash" };

const httpError = (statusCode: number) => Object.assign(new Error(`HTTP ${statusCode}`), { statusCode });

/** A 429 shaped like Gemini's: the wait time in the message, the quota id in the body. */
const rateLimited = (seconds: number, daily = false) =>
  Object.assign(new Error(`You exceeded your current quota. * Quota exceeded for metric: free_tier_requests, limit: 20. Please retry in ${seconds}s.`), {
    statusCode: 429,
    responseBody: JSON.stringify({
      error: {
        code: 429,
        status: "RESOURCE_EXHAUSTED",
        details: [
          {
            "@type": "type.googleapis.com/google.rpc.QuotaFailure",
            violations: [{ quotaId: daily ? "GenerateRequestsPerDayPerProjectPerModel-FreeTier" : "GenerateRequestsPerMinutePerProjectPerModel-FreeTier" }],
          },
          { "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: `${seconds}s` },
        ],
      },
    }),
  });

/** Runs the chain with a scripted list of outcomes per model and records what happened. */
async function run(
  script: Record<string, (Error | { value: string })[]>,
  chain = [MISTRAL, GEMINI, GEMINI_OLD],
  pauses = new Pauses(),
  now = () => 0,
) {
  const records: AttemptRecord[] = [];
  const waits: number[] = [];
  const calls: string[] = [];
  const position: Record<string, number> = {};
  const outcome = runWithFallback<string>({
    chain,
    pauses,
    now,
    record: async (entry) => void records.push(entry),
    sleep: async (ms) => void waits.push(ms),
    attempt: async (ref) => {
      calls.push(ref.model);
      const step = (position[ref.model] = (position[ref.model] ?? -1) + 1);
      const next = script[ref.model]?.[step] ?? httpError(500);
      if (next instanceof Error) throw next;
      return { value: next.value, inputTokens: 10, outputTokens: 5 };
    },
  });
  return { outcome, records, waits, calls };
}

describe("classifyError", () => {
  it("retries network errors, timeouts, invalid output and 5xx", () => {
    expect(classifyError(new Error("fetch failed"))).toBe("retry");
    expect(classifyError(httpError(500))).toBe("retry");
    expect(classifyError(httpError(503))).toBe("retry");
    expect(classifyError(httpError(408))).toBe("retry");
  });

  it("goes to the next model on 429 and other 4xx errors", () => {
    expect(classifyError(httpError(429))).toBe("next_model");
    expect(classifyError(httpError(400))).toBe("next_model");
    expect(classifyError(httpError(401))).toBe("next_model");
  });
});

describe("rateLimitOf", () => {
  it("reads the wait time and tells a per-minute limit from a daily quota", () => {
    expect(rateLimitOf(rateLimited(37.4))).toEqual({ daily: false, waitMs: 37_400 });
    expect(rateLimitOf(rateLimited(12, true))).toEqual({ daily: true, waitMs: 12_000 });
  });

  it("reads the wait time from the body when the message has none", () => {
    const error = Object.assign(new Error("Too many requests"), { statusCode: 429, responseBody: '{"retryDelay": "9s"}' });
    expect(rateLimitOf(error)).toEqual({ daily: false, waitMs: 9_000 });
  });

  it("reads Groq's wording: seconds, milliseconds, minutes, and daily limits", () => {
    const groq = (text: string) => Object.assign(new Error(text), { statusCode: 429 });
    const perMinute = "Rate limit reached for model `openai/gpt-oss-120b` on tokens per minute (TPM): Limit 8000, Used 7800, Requested 1200.";
    expect(rateLimitOf(groq(`${perMinute} Please try again in 3.75s.`))).toEqual({ daily: false, waitMs: 3_750 });
    expect(rateLimitOf(groq(`${perMinute} Please try again in 450ms.`))).toEqual({ daily: false, waitMs: 450 });
    expect(rateLimitOf(groq("Rate limit reached on tokens per day (TPD): Limit 200000. Please try again in 14m22.5s."))).toEqual({
      daily: true,
      waitMs: 862_500,
    });
  });

  it("uses a default wait when the provider gives none, and ignores errors that are not a 429", () => {
    expect(rateLimitOf(httpError(429))).toEqual({ daily: false, waitMs: DEFAULT_RATE_LIMIT_WAIT_MS });
    expect(rateLimitOf(httpError(500))).toBeNull();
    expect(rateLimitOf(new Error("retry in 5s"))).toBeNull();
  });
});

describe("runWithFallback", () => {
  it("returns the first model's answer and logs one successful call with tokens", async () => {
    const { outcome, records, calls } = await run({ [MISTRAL.model]: [{ value: "ok" }] });
    expect(await outcome).toBe("ok");
    expect(calls).toEqual([MISTRAL.model]);
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ ok: true, inputTokens: 10, outputTokens: 5 });
  });

  it("retries a server error with 1 s then 3 s of waiting, and logs every attempt", async () => {
    const { outcome, records, waits } = await run({
      [MISTRAL.model]: [httpError(500), httpError(502), { value: "third time" }],
    });
    expect(await outcome).toBe("third time");
    expect(waits).toEqual([1000, 3000]);
    expect(records.map((r) => r.ok)).toEqual([false, false, true]);
  });

  it("falls back to Gemini at once on a 429, without waiting or retrying Mistral", async () => {
    const { outcome, waits, calls } = await run({
      [MISTRAL.model]: [httpError(429)],
      [GEMINI.model]: [{ value: "from gemini" }],
    });
    expect(await outcome).toBe("from gemini");
    expect(calls).toEqual([MISTRAL.model, GEMINI.model]);
    expect(waits).toEqual([]);
  });

  it("gives up on a model after 3 failed attempts and tries the next one", async () => {
    const { outcome, calls } = await run({ [GEMINI_OLD.model]: [{ value: "last resort" }] });
    expect(await outcome).toBe("last resort");
    // Mistral and Gemini 3.8 default to HTTP 500 every time: 3 attempts each.
    expect(calls.filter((c) => c === MISTRAL.model)).toHaveLength(3);
    expect(calls.filter((c) => c === GEMINI.model)).toHaveLength(3);
  });

  it("throws one clear error when every model fails", async () => {
    const { outcome } = await run({ [MISTRAL.model]: [httpError(400)], [GEMINI.model]: [httpError(400)], [GEMINI_OLD.model]: [httpError(400)] });
    await expect(outcome).rejects.toBeInstanceOf(AllModelsFailedError);
    await expect(outcome).rejects.toThrow(/mistral-medium-latest: HTTP 400/);
  });
});

describe("rate limits (429)", () => {
  it("when every model is busy for the minute, waits as asked and goes through the chain once more", async () => {
    const { outcome, waits, calls } = await run({
      [MISTRAL.model]: [rateLimited(20), rateLimited(20)],
      [GEMINI.model]: [rateLimited(37.5), rateLimited(37.5)],
      [GEMINI_OLD.model]: [rateLimited(12), { value: "after waiting" }],
    });
    expect(await outcome).toBe("after waiting");
    expect(waits).toEqual([13_000]); // the shortest wait asked for, plus 1 s
    expect(calls).toEqual([MISTRAL.model, GEMINI.model, GEMINI_OLD.model, MISTRAL.model, GEMINI.model, GEMINI_OLD.model]);
  });

  it("waits only once: a second round of 429s ends with a clear error", async () => {
    const busy = [rateLimited(10), rateLimited(10)];
    const { outcome, waits } = await run({ [MISTRAL.model]: busy, [GEMINI.model]: busy, [GEMINI_OLD.model]: busy });
    await expect(outcome).rejects.toThrow(/too many requests/);
    expect(waits).toEqual([11_000]);
  });

  it("does not wait when the provider asks for more than about a minute", async () => {
    const { outcome, waits } = await run({
      [MISTRAL.model]: [rateLimited(300)],
      [GEMINI.model]: [rateLimited(300)],
      [GEMINI_OLD.model]: [rateLimited(300)],
    });
    await expect(outcome).rejects.toBeInstanceOf(AllModelsFailedError);
    expect(waits).toEqual([]);
  });

  it("skips a model whose daily quota is used up, for an hour, without waiting", async () => {
    const pauses = new Pauses();
    let time = 0;
    const clock = () => time;
    const chain = [GEMINI, GEMINI_OLD];
    const first = await run({ [GEMINI.model]: [rateLimited(40, true)], [GEMINI_OLD.model]: [{ value: "a" }] }, chain, pauses, clock);
    expect(await first.outcome).toBe("a");
    expect(first.waits).toEqual([]);

    time = DAILY_LIMIT_PAUSE_MS - 1;
    const later = await run({ [GEMINI_OLD.model]: [{ value: "b" }] }, chain, pauses, clock);
    expect(await later.outcome).toBe("b");
    expect(later.calls).toEqual([GEMINI_OLD.model]); // Gemini 3.8 not even tried

    time = DAILY_LIMIT_PAUSE_MS + 1;
    const nextHour = await run({ [GEMINI.model]: [{ value: "c" }] }, chain, pauses, clock);
    expect(await nextHour.outcome).toBe("c");
  });

  it("says in the error that the daily quota is used up", async () => {
    const pauses = new Pauses();
    const chain = [GEMINI, GEMINI_OLD];
    const first = await run({ [GEMINI.model]: [rateLimited(5, true)], [GEMINI_OLD.model]: [rateLimited(5, true)] }, chain, pauses);
    await expect(first.outcome).rejects.toThrow(/daily free quota is used up/);
    const second = await run({}, chain, pauses);
    await expect(second.outcome).rejects.toThrow(/gemini-3.6-flash: skipped \(its daily free quota is used up\)/);
    expect(second.calls).toEqual([]);
  });

  it("marks the error 'daily quota used up' only when EVERY model is out for the day", async () => {
    const pauses = new Pauses();
    const chain = [GEMINI, GEMINI_OLD];
    // One model failed on its daily quota, the other on a per-minute limit: tomorrow is not the only hope.
    const mixed = await run({ [GEMINI.model]: [rateLimited(5, true)], [GEMINI_OLD.model]: [rateLimited(300)] }, chain, pauses);
    const mixedError = await mixed.outcome.catch((error: unknown) => error);
    expect(isDailyQuotaUsedUp(mixedError)).toBe(false);

    // Now the second one is out for the day too; the first is still skipped from before.
    const allOut = await run({ [GEMINI_OLD.model]: [rateLimited(5, true)] }, chain, pauses);
    const allOutError = await allOut.outcome.catch((error: unknown) => error);
    expect(isDailyQuotaUsedUp(allOutError)).toBe(true);

    // And a later call, where both are only skipped, says the same without calling anyone.
    const later = await run({}, chain, pauses);
    expect(isDailyQuotaUsedUp(await later.outcome.catch((error: unknown) => error))).toBe(true);
    expect(later.calls).toEqual([]);
  });

  it("does not call a timeout or a server error a daily quota", async () => {
    const { outcome } = await run({ [GEMINI.model]: [httpError(500), httpError(500), httpError(500)] }, [GEMINI]);
    expect(isDailyQuotaUsedUp(await outcome.catch((error: unknown) => error))).toBe(false);
    expect(isDailyQuotaUsedUp(new Error("daily"))).toBe(false);
  });
});

describe("account problems (401, 402, 403)", () => {
  it("recognises them, but not a 429", () => {
    expect(isAccountProblem(httpError(402))).toBe(true);
    expect(isAccountProblem(httpError(401))).toBe(true);
    expect(isAccountProblem(httpError(403))).toBe(true);
    expect(isAccountProblem(httpError(429))).toBe(false);
    expect(isAccountProblem(new Error("fetch failed"))).toBe(false);
  });

  it("skips a provider that was refused, so the next call does not fail on it again", async () => {
    const pauses = new Pauses();
    const first = await run({ [MISTRAL.model]: [httpError(402)], [GEMINI.model]: [{ value: "a" }] }, undefined, pauses);
    expect(await first.outcome).toBe("a");
    expect(first.calls).toEqual([MISTRAL.model, GEMINI.model]);

    // Same pause list, a second call: Mistral is not even tried.
    const second = await run({ [GEMINI.model]: [{ value: "b" }] }, undefined, pauses);
    expect(await second.outcome).toBe("b");
    expect(second.calls).toEqual([GEMINI.model]);
    expect(second.records).toHaveLength(1); // no failed Mistral row in the log
  });

  it("tries the provider again after the pause ends", async () => {
    const pauses = new Pauses();
    let time = 0;
    const clock = () => time;
    const first = await run({ [MISTRAL.model]: [httpError(402)], [GEMINI.model]: [{ value: "a" }] }, undefined, pauses, clock);
    await first.outcome;

    time = PROVIDER_PAUSE_MS - 1;
    const stillPaused = await run({ [GEMINI.model]: [{ value: "b" }] }, undefined, pauses, clock);
    await stillPaused.outcome;
    expect(stillPaused.calls).toEqual([GEMINI.model]);

    time = PROVIDER_PAUSE_MS + 1;
    const afterPause = await run({ [MISTRAL.model]: [{ value: "c" }] }, undefined, pauses, clock);
    expect(await afterPause.outcome).toBe("c");
    expect(afterPause.calls).toEqual([MISTRAL.model]);
  });

  it("does not pause a provider because of a 429", async () => {
    const pauses = new Pauses();
    const first = await run({ [MISTRAL.model]: [httpError(429)], [GEMINI.model]: [{ value: "a" }] }, undefined, pauses);
    await first.outcome;
    const second = await run({ [MISTRAL.model]: [{ value: "b" }] }, undefined, pauses);
    expect(await second.outcome).toBe("b");
    expect(second.calls).toEqual([MISTRAL.model]);
  });

  it("explains in the error when every provider is paused", async () => {
    const pauses = new Pauses();
    pauses.pause("mistral", 0, PROVIDER_PAUSE_MS, "the mistral account was refused a few minutes ago");
    pauses.pause("google", 0, PROVIDER_PAUSE_MS, "the google account was refused a few minutes ago");
    const { outcome } = await run({}, undefined, pauses);
    await expect(outcome).rejects.toThrow(/skipped/);
  });
});

// What a request cut off by AbortSignal.timeout() throws.
const timeoutError = () => Object.assign(new Error("The operation was aborted due to timeout"), { name: "TimeoutError" });

describe("a model that does not answer in time", () => {
  it("is recognised from its name or its message", () => {
    expect(isTimeout(timeoutError())).toBe(true);
    expect(isTimeout(new Error("The operation was aborted due to timeout"))).toBe(true);
    expect(isTimeout(new Error("fetch failed"))).toBe(false);
    expect(isTimeout(httpError(500))).toBe(false);
  });

  it("is not asked again: the next model is tried at once, without waiting", async () => {
    const { outcome, calls, waits } = await run({ [GEMINI.model]: [timeoutError()], [GEMINI_OLD.model]: [{ value: "from the next model" }] }, [GEMINI, GEMINI_OLD]);
    expect(await outcome).toBe("from the next model");
    expect(calls).toEqual([GEMINI.model, GEMINI_OLD.model]);
    expect(waits).toEqual([]);
  });

  it("is skipped for a few minutes, so the next request does not wait for it again", async () => {
    const pauses = new Pauses();
    let time = 0;
    const clock = () => time;
    const chain = [GEMINI, GEMINI_OLD];
    const first = await run({ [GEMINI.model]: [timeoutError()], [GEMINI_OLD.model]: [{ value: "a" }] }, chain, pauses, clock);
    expect(await first.outcome).toBe("a");

    time = TIMEOUT_PAUSE_MS - 1;
    const soon = await run({ [GEMINI_OLD.model]: [{ value: "b" }] }, chain, pauses, clock);
    expect(await soon.outcome).toBe("b");
    expect(soon.calls).toEqual([GEMINI_OLD.model]);

    time = TIMEOUT_PAUSE_MS + 1;
    const later = await run({ [GEMINI.model]: [{ value: "c" }] }, chain, pauses, clock);
    expect(await later.outcome).toBe("c");
    expect(later.calls).toEqual([GEMINI.model]);
  });
});

describe("a deadline (a web page is waiting)", () => {
  /** A fake clock: every attempt takes `attemptMs`, and a wait takes as long as asked. */
  async function runWithDeadline(args: { script: Record<string, (Error | { value: string })[]>; chain: ModelRef[]; deadlineAt?: number; attemptMs: number }) {
    let time = 0;
    const calls: string[] = [];
    const remaining: (number | null)[] = [];
    const waits: number[] = [];
    const position: Record<string, number> = {};
    const outcome = runWithFallback<string>({
      chain: args.chain,
      pauses: new Pauses(),
      now: () => time,
      deadlineAt: args.deadlineAt,
      record: async () => {},
      sleep: async (ms) => {
        waits.push(ms);
        time += ms;
      },
      attempt: async (ref, remainingMs) => {
        calls.push(ref.model);
        remaining.push(remainingMs);
        time += args.attemptMs;
        const step = (position[ref.model] = (position[ref.model] ?? -1) + 1);
        const next = args.script[ref.model]?.[step] ?? httpError(500);
        if (next instanceof Error) throw next;
        return { value: next.value };
      },
    });
    return { outcome, calls, remaining, waits };
  }

  it("tells every attempt how much time is left (null when there is no deadline)", async () => {
    const withDeadline = await runWithDeadline({ script: { [GEMINI.model]: [{ value: "ok" }] }, chain: [GEMINI], deadlineAt: 30_000, attemptMs: 1000 });
    expect(await withDeadline.outcome).toBe("ok");
    expect(withDeadline.remaining).toEqual([30_000]);

    const without = await runWithDeadline({ script: { [GEMINI.model]: [{ value: "ok" }] }, chain: [GEMINI], attemptMs: 1000 });
    await without.outcome;
    expect(without.remaining).toEqual([null]);
  });

  it("starts no new attempt when too little time is left, and says so", async () => {
    // The first model hangs for 9 s of a 10 s deadline: 1 s is left, less than a useful attempt needs.
    const { outcome, calls } = await runWithDeadline({
      script: { [GEMINI.model]: [timeoutError()], [GEMINI_OLD.model]: [{ value: "too late" }] },
      chain: [GEMINI, GEMINI_OLD],
      deadlineAt: 10_000,
      attemptMs: 9000,
    });
    await expect(outcome).rejects.toBeInstanceOf(AllModelsFailedError);
    await expect(outcome).rejects.toThrow(/no time left/);
    expect(calls).toEqual([GEMINI.model]);
    expect(MIN_ATTEMPT_MS).toBeGreaterThan(1000); // the premise of this test
  });

  it("does not start the 1 s or 3 s wait before a retry that could not finish", async () => {
    const { outcome, calls, waits } = await runWithDeadline({ script: { [GEMINI.model]: [httpError(500), { value: "late" }] }, chain: [GEMINI], deadlineAt: 2500, attemptMs: 0 });
    await expect(outcome).rejects.toThrow(/no time left/);
    expect(calls).toHaveLength(1);
    expect(waits).toEqual([]);
  });

  it("still retries when the deadline leaves room for the wait and the next attempt", async () => {
    const { outcome, waits } = await runWithDeadline({ script: { [GEMINI.model]: [httpError(500), { value: "second try" }] }, chain: [GEMINI], deadlineAt: 20_000, attemptMs: 500 });
    expect(await outcome).toBe("second try");
    expect(waits).toEqual([1000]);
  });

  it("does not wait for a rate limit that would not clear before the deadline", async () => {
    const { outcome, waits, calls } = await runWithDeadline({
      script: { [GEMINI.model]: [rateLimited(30), { value: "never" }] },
      chain: [GEMINI],
      deadlineAt: 20_000,
      attemptMs: 100,
    });
    await expect(outcome).rejects.toThrow(/would not clear before the deadline/);
    expect(waits).toEqual([]);
    expect(calls).toEqual([GEMINI.model]);
  });

  it("without a deadline, behaves as before: waits out a short rate limit and tries again", async () => {
    const { outcome, waits } = await runWithDeadline({ script: { [GEMINI.model]: [rateLimited(12), { value: "after waiting" }] }, chain: [GEMINI], attemptMs: 100 });
    expect(await outcome).toBe("after waiting");
    expect(waits).toEqual([13_000]);
  });
});

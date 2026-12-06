// Proves that every external service accepts our keys. One line per service:
//   ✅ name: detail    or    ❌ name: reason
// Secret values are never printed: keys only travel in request headers, and any error
// text is scrubbed of known secrets before it is shown.
import "./load-env";
import { neon } from "@neondatabase/serverless";
import { z } from "zod";
import { getModelChain, MISTRAL } from "@/lib/ai/models";
import { eventTypeConfigFromEnv, findEventType } from "@/lib/calendar/event-type";

const TIMEOUT_MS = 15_000;

type CheckResult = { ok: boolean; text: string };
type Check = { name: string; run: () => Promise<CheckResult> };

const ok = (text: string): CheckResult => ({ ok: true, text });
const fail = (text: string): CheckResult => ({ ok: false, text });
const notSet = (...names: string[]): CheckResult => fail(`not set (${names.join(", ")})`);

// ---------- Keeping secrets out of the output ----------

const SECRET_VARIABLES = [
  "DATABASE_URL",
  "DATABASE_URL_UNPOOLED",
  "AUTH_SECRET",
  "DEMO_USER_PASSWORD",
  "MISTRAL_API_KEY",
  "GOOGLE_GENERATIVE_AI_API_KEY",
  "GROQ_API_KEY",
  "TAVILY_API_KEY",
  "CAL_API_KEY",
];

function secretValues(): string[] {
  const values: string[] = [];
  for (const name of SECRET_VARIABLES) {
    const value = process.env[name];
    if (!value) continue;
    values.push(value);
    // A database URL also contains its password on its own.
    if (name.startsWith("DATABASE_URL")) {
      try {
        const password = decodeURIComponent(new URL(value).password);
        if (password) values.push(password);
      } catch {
        // Not a URL: the whole value is already hidden.
      }
    }
  }
  return values.filter((value) => value.length >= 6);
}

function hideSecrets(text: string): string {
  let safe = text;
  for (const value of secretValues()) safe = safe.split(value).join("[hidden]");
  return safe;
}

// ---------- HTTP helpers ----------

async function getJson(url: string, init: RequestInit = {}) {
  const response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
  const text = await response.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    // Not JSON: keep the text.
  }
  return { status: response.status, body };
}

/** Pulls the short error message out of an API error response (each API words it differently). */
function apiMessage(body: unknown): string | undefined {
  if (typeof body === "string") return body;
  if (!body || typeof body !== "object") return undefined;
  const record = body as Record<string, unknown>;
  for (const key of ["message", "error", "detail"]) {
    const value = record[key];
    if (typeof value === "string") return value;
    const nested = apiMessage(value);
    if (nested) return nested;
  }
  return undefined;
}

function httpFailure(status: number, body: unknown): CheckResult {
  const message = apiMessage(body)?.replace(/\s+/g, " ").trim().slice(0, 160);
  return fail(`HTTP ${status}${message ? ` — ${message}` : ""}`);
}

async function withTimeout<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer after ${TIMEOUT_MS / 1000} s`)), TIMEOUT_MS);
  });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

// ---------- The checks ----------

function neonCheck(variable: "DATABASE_URL" | "DATABASE_URL_UNPOOLED") {
  return async (): Promise<CheckResult> => {
    const url = process.env[variable];
    if (!url) return notSet(variable);
    const sql = neon(url);
    const rows = await withTimeout(sql`select 1 as ok`);
    return rows[0]?.ok === 1 ? ok("select 1 → 1") : fail("unexpected answer to select 1");
  };
}

async function checkMistral(): Promise<CheckResult> {
  // Mistral was taken out of the chain (its Free plan has no API access), so a failure here no
  // longer matters. The check is kept for the day it is put back.
  const inChain = getModelChain("short").some((ref) => ref.provider === "mistral");
  if (!inChain) return ok("not used (taken out of the model chain: its Free plan has no API access)");
  const key = process.env.MISTRAL_API_KEY;
  if (!key) return notSet("MISTRAL_API_KEY");
  const { status, body } = await getJson("https://api.mistral.ai/v1/models", {
    headers: { Authorization: `Bearer ${key}` },
  });
  if (status !== 200) return httpFailure(status, body);

  const parsed = z
    .object({
      data: z.array(
        z.object({
          id: z.string(),
          capabilities: z.object({ completion_chat: z.boolean().optional() }).optional(),
        }),
      ),
    })
    .parse(body);
  // Only chat models matter for us (writing and classifying text).
  const ids = [
    ...new Set(parsed.data.filter((m) => m.capabilities?.completion_chat).map((m) => m.id)),
  ].sort();

  // Listing models works even when the account may not call them (no plan chosen: HTTP 402),
  // so one 1-token chat request with the model the app uses proves the key is really usable.
  const model = MISTRAL.model;
  const chat = await getJson("https://api.mistral.ai/v1/chat/completions", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model, messages: [{ role: "user", content: "Say OK." }], max_tokens: 1 }),
  });
  if (chat.status === 402) {
    return fail(
      `the key is valid, but ${model} refuses chat calls (HTTP 402: no plan). ` +
        "Choose the free Experiment plan in the Mistral console. Until then the app uses Gemini.",
    );
  }
  if (chat.status !== 200) return httpFailure(chat.status, chat.body);
  return ok(`a test chat call to ${model} works · ${ids.length} chat models: ${ids.join(", ")}`);
}

async function checkGemini(): Promise<CheckResult> {
  const key = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  if (!key) return notSet("GOOGLE_GENERATIVE_AI_API_KEY");
  const { status, body } = await getJson(
    "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000",
    { headers: { "x-goog-api-key": key } },
  );
  if (status !== 200) return httpFailure(status, body);

  const parsed = z
    .object({
      models: z
        .array(
          z.object({
            name: z.string(),
            supportedGenerationMethods: z.array(z.string()).optional(),
          }),
        )
        .default([]),
    })
    .parse(body);
  const ids = parsed.models
    .filter((m) => !m.supportedGenerationMethods || m.supportedGenerationMethods.includes("generateContent"))
    .map((m) => m.name.replace(/^models\//, ""))
    .filter((id) => id.includes("flash"))
    // Skip special-purpose variants: we only need models that write text.
    .filter((id) => !/(image|tts|audio|live|embedding)/.test(id))
    .sort();
  const lite = ids.filter((id) => id.includes("flash-lite"));
  const flash = ids.filter((id) => !id.includes("flash-lite"));
  if (ids.length === 0) return fail("the key works, but no Flash models are available to it");
  const wanted = getModelChain("long").map((ref) => ref.model);
  const missing = wanted.filter((model) => !ids.includes(model));
  if (missing.length > 0) {
    return fail(`the key works, but these models of our chain are not available to it: ${missing.join(", ")}`);
  }
  return ok(`all ${wanted.length} models of our chain exist (${wanted.join(" → ")}) · Flash: ${flash.join(", ")} · Flash-Lite: ${lite.join(", ")}`);
}

async function checkGroq(): Promise<CheckResult> {
  const key = process.env.GROQ_API_KEY;
  if (!key) return notSet("GROQ_API_KEY");
  const headers = { Authorization: `Bearer ${key}`, "Content-Type": "application/json" };
  const models = await getJson("https://api.groq.com/openai/v1/models", { headers });
  if (models.status !== 200) return httpFailure(models.status, models.body);

  // The key is valid if the list works; one tiny chat call proves the model we use answers.
  const model = getModelChain("short").find((ref) => ref.provider === "groq")?.model;
  if (!model) return fail("no Groq model in the chain");
  const chat = await getJson("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers,
    body: JSON.stringify({ model, messages: [{ role: "user", content: "Say OK." }], max_completion_tokens: 40, reasoning_effort: "low" }),
  });
  if (chat.status !== 200) return httpFailure(chat.status, chat.body);
  return ok(`a test chat call to ${model} works (used for short tasks only: drafts and replies)`);
}

async function checkTavily(): Promise<CheckResult> {
  const key = process.env.TAVILY_API_KEY;
  if (!key) return notSet("TAVILY_API_KEY");
  const { status, body } = await getJson("https://api.tavily.com/search", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      query: "Shopify brand hiring a finance manager",
      search_depth: "basic",
      max_results: 1,
    }),
  });
  if (status !== 200) return httpFailure(status, body);

  const parsed = z
    .object({ results: z.array(z.unknown()), response_time: z.coerce.number().optional() })
    .parse(body);
  const seconds = parsed.response_time !== undefined ? ` in ${parsed.response_time.toFixed(2)} s` : "";
  return ok(`basic search works (${parsed.results.length} result${seconds}, 1 credit used)`);
}

async function checkCal(): Promise<CheckResult> {
  // The event type is found from CAL_USERNAME + CAL_EVENT_SLUG (CAL_EVENT_TYPE_ID is optional).
  const eventType = await findEventType(eventTypeConfigFromEnv());
  const text = `event type #${eventType.id} "${eventType.title}", ${eventType.lengthInMinutes} minutes`;
  return ok(eventType.note ? `${text} (note: ${eventType.note})` : text);
}

const SERVICE_CHECKS: Check[] = [
  { name: "Neon (app connection)", run: neonCheck("DATABASE_URL") },
  { name: "Neon (direct connection, for schema changes)", run: neonCheck("DATABASE_URL_UNPOOLED") },
  { name: "Mistral", run: checkMistral },
  { name: "Google Gemini", run: checkGemini },
  { name: "Groq", run: checkGroq },
  { name: "Tavily", run: checkTavily },
  { name: "Cal.com", run: checkCal },
];

// Settings that are not API keys: only "set" or "not set" is ever shown.
const isSet = (name: string) => async (): Promise<CheckResult> =>
  process.env[name]?.trim() ? ok("set") : notSet(name);

async function checkAuthSecret(): Promise<CheckResult> {
  const secret = process.env.AUTH_SECRET;
  if (!secret) return notSet("AUTH_SECRET");
  return secret.length >= 32 ? ok("set (long enough)") : fail("too short: use at least 32 characters");
}

const SETTING_CHECKS: Check[] = [
  { name: "AUTH_SECRET", run: checkAuthSecret },
  { name: "DEMO_USER_EMAIL", run: isSet("DEMO_USER_EMAIL") },
  { name: "DEMO_USER_PASSWORD", run: isSet("DEMO_USER_PASSWORD") },
  { name: "DEMO_ATTENDEE_EMAIL", run: isSet("DEMO_ATTENDEE_EMAIL") },
  { name: "CAL_USERNAME", run: isSet("CAL_USERNAME") },
  { name: "CAL_EVENT_SLUG", run: isSet("CAL_EVENT_SLUG") },
];

async function runAll(checks: Check[]): Promise<number> {
  // Run in parallel, print in a fixed order. A failing check never stops the others.
  const results = await Promise.all(
    checks.map((check) =>
      check.run().catch((error: unknown) =>
        fail(error instanceof Error ? error.message : String(error)),
      ),
    ),
  );
  let failures = 0;
  checks.forEach((check, i) => {
    const result = results[i];
    if (!result.ok) failures += 1;
    console.log(`${result.ok ? "✅" : "❌"} ${check.name}: ${hideSecrets(result.text)}`);
  });
  return failures;
}

async function main() {
  console.log("External services (secret values are never printed)\n");
  const serviceFailures = await runAll(SERVICE_CHECKS);
  console.log("\nOther settings\n");
  const settingFailures = await runAll(SETTING_CHECKS);

  const total = SERVICE_CHECKS.length + SETTING_CHECKS.length;
  const failures = serviceFailures + settingFailures;
  console.log(`\n${total - failures} of ${total} checks passed.`);
  process.exitCode = failures > 0 ? 1 : 0;
}

void main();

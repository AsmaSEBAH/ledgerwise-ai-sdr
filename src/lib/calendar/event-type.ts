// Finds the Cal.com event type we book into. Cal.com's new UI no longer shows the numeric
// event type ID, so the normal way is username + event slug (both visible in the public link).
// No "server-only" import on purpose: scripts/check-keys.ts uses this file too.
import { z } from "zod";

// Each Cal.com v2 endpoint has its own version header. A wrong value silently falls back to an
// older version of the endpoint instead of failing (see docs/DECISIONS.md, Phase 1).
export const CAL_API_VERSION_EVENT_TYPES = "2026-06-12";
const TIMEOUT_MS = 15_000;

export type EventType = {
  id: number;
  title: string;
  lengthInMinutes: number;
  /** Something the person should fix in their settings, even though the lookup worked. */
  note?: string;
};

export type EventTypeConfig = {
  apiKey?: string;
  username?: string;
  eventSlug?: string;
  /** Optional. When set, it wins over username + slug. */
  eventTypeId?: string;
};

const eventTypeSchema = z.object({
  id: z.number(),
  title: z.string(),
  lengthInMinutes: z.number(),
});

export function eventTypeConfigFromEnv(env: NodeJS.ProcessEnv = process.env): EventTypeConfig {
  const clean = (value: string | undefined) => value?.trim() || undefined;
  return {
    apiKey: clean(env.CAL_API_KEY),
    username: clean(env.CAL_USERNAME),
    eventSlug: clean(env.CAL_EVENT_SLUG),
    eventTypeId: clean(env.CAL_EVENT_TYPE_ID),
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function getJson(url: string, apiKey: string, fetchImpl: typeof fetch): Promise<unknown> {
  const response = await fetchImpl(url, {
    headers: { Authorization: `Bearer ${apiKey}`, "cal-api-version": CAL_API_VERSION_EVENT_TYPES },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`HTTP ${response.status} — ${text.replace(/\s+/g, " ").trim().slice(0, 160)}`);
  }
  return JSON.parse(text) as unknown;
}

/**
 * The event type to book into. Throws an Error with a plain-English message when it cannot be found.
 * `fetchImpl` is a parameter only so tests can run without the network.
 */
export async function findEventType(
  config: EventTypeConfig,
  fetchImpl: typeof fetch = fetch,
): Promise<EventType> {
  const { apiKey, username, eventSlug, eventTypeId } = config;
  if (!apiKey) throw new Error("not set (CAL_API_KEY)");

  let note: string | undefined;
  if (eventTypeId) {
    const looksValid = /^\d+$/.test(eventTypeId) || UUID.test(eventTypeId);
    if (looksValid) {
      const body = await getJson(
        `https://api.cal.com/v2/event-types/${encodeURIComponent(eventTypeId)}`,
        apiKey,
        fetchImpl,
      );
      return z.object({ data: eventTypeSchema }).parse(body).data;
    }
    const problem =
      "CAL_EVENT_TYPE_ID should be only the number at the end of app.cal.com/event-types/<ID>" +
      (eventTypeId.includes("/") ? " (it looks like a full link)" : "");
    // The ID is optional now: a wrong one must not break a working username + slug setup.
    if (!username || !eventSlug) throw new Error(`${problem}. You can also set CAL_EVENT_SLUG instead.`);
    note = `${problem}. It was ignored; you can delete that line.`;
  }

  if (!username || !eventSlug) {
    const missing = [!username && "CAL_USERNAME", !eventSlug && "CAL_EVENT_SLUG"].filter(Boolean);
    throw new Error(`not set (${missing.join(", ")})`);
  }
  const query = new URLSearchParams({ username, eventSlug });
  const body = await getJson(`https://api.cal.com/v2/event-types?${query}`, apiKey, fetchImpl);
  // The docs do not say the answer is a single item, so read the first one and handle "none".
  const found = z.object({ data: z.array(eventTypeSchema) }).parse(body).data[0];
  if (!found) {
    throw new Error(
      `no event type with the slug "${eventSlug}" for the Cal.com user "${username}" ` +
        "(check CAL_USERNAME and CAL_EVENT_SLUG against your public booking link)",
    );
  }
  return { ...found, note };
}

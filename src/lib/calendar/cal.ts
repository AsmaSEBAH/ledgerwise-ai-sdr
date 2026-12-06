// Cal.com API v2: the free times of our event type, and booking one of them.
// No "server-only" import on purpose: it takes its settings as arguments, so tests and scripts can use it.
//
// Each v2 endpoint has its own version header (read from Cal.com's OpenAPI file, Dec 2026):
//   GET  /v2/slots     cal-api-version: 2024-09-04
//   POST /v2/bookings  cal-api-version: 2026-02-25
// A wrong value silently falls back to an older version instead of failing (see docs/DECISIONS.md, Phase 1).
// The API key goes in the Authorization header, never in the URL.
import { z } from "zod";
import { findEventType, type EventTypeConfig } from "./event-type";

export const CAL_API_VERSION_SLOTS = "2024-09-04";
export const CAL_API_VERSION_BOOKINGS = "2026-02-25";
/** Calls are offered and confirmed in New York time (Ledgerwise is US-based). */
export const CALL_TIME_ZONE = "America/New_York";
const API = "https://api.cal.com/v2";
const TIMEOUT_MS = 15_000;

export type BookedCall = {
  uid: string;
  startIso: string;
  endIso: string;
  meetingUrl: string | null;
};

export type BookingRequest = {
  /** The start of the chosen free time, as an ISO date. */
  startIso: string;
  name: string;
  /** Always DEMO_ATTENDEE_EMAIL: invites never go to a real prospect. */
  email: string;
};

/** What the reply agent needs from a calendar. Tests and the evaluation pass a fake. */
export type CalendarClient = {
  /** Free start times between the two dates, earliest first, as ISO strings in UTC. */
  freeSlots(from: Date, to: Date): Promise<string[]>;
  book(request: BookingRequest): Promise<BookedCall>;
};

export type CalConfig = EventTypeConfig & { apiKey: string };

// The docs describe a day's slots as strings in one place and as { start } objects in another: accept both.
const slotsSchema = z.object({
  data: z.record(z.string(), z.array(z.union([z.string(), z.object({ start: z.string() })]))),
});

const bookingSchema = z.object({
  data: z.object({
    uid: z.string(),
    start: z.string(),
    end: z.string(),
    meetingUrl: z.string().nullish(),
  }),
});

async function calJson(url: string, init: RequestInit, version: string, apiKey: string, fetchImpl: typeof fetch): Promise<unknown> {
  const response = await fetchImpl(url, {
    ...init,
    headers: { Authorization: `Bearer ${apiKey}`, "cal-api-version": version, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const text = await response.text();
  if (!response.ok) {
    // The body is Cal.com's error message: it never contains our key.
    throw new Error(`Cal.com answered HTTP ${response.status}: ${text.replace(/\s+/g, " ").trim().slice(0, 200)}`);
  }
  return JSON.parse(text) as unknown;
}

/** Reads the free start times out of the slots answer: a list of ISO dates in UTC, earliest first. */
export function parseSlots(body: unknown): string[] {
  const days = slotsSchema.parse(body).data;
  const starts = Object.values(days)
    .flat()
    .map((slot) => new Date(typeof slot === "string" ? slot : slot.start))
    .filter((date) => !Number.isNaN(date.getTime()))
    .map((date) => date.toISOString());
  return [...new Set(starts)].sort();
}

/** `fetchImpl` is a parameter only so tests can run without the network. */
export function createCalClient(config: CalConfig, fetchImpl: typeof fetch = fetch): CalendarClient {
  let eventTypeId: Promise<number> | undefined;
  const getEventTypeId = () => (eventTypeId ??= findEventType(config, fetchImpl).then((found) => found.id));

  return {
    async freeSlots(from, to) {
      const query = new URLSearchParams({
        eventTypeId: String(await getEventTypeId()),
        start: from.toISOString(),
        end: to.toISOString(),
        timeZone: CALL_TIME_ZONE,
      });
      return parseSlots(await calJson(`${API}/slots?${query}`, { method: "GET" }, CAL_API_VERSION_SLOTS, config.apiKey, fetchImpl));
    },

    async book(request) {
      const body = {
        start: request.startIso,
        eventTypeId: await getEventTypeId(),
        attendee: { name: request.name, email: request.email, timeZone: CALL_TIME_ZONE },
        metadata: { source: "ledgerwise-ai-sdr" },
      };
      const answer = await calJson(`${API}/bookings`, { method: "POST", body: JSON.stringify(body) }, CAL_API_VERSION_BOOKINGS, config.apiKey, fetchImpl);
      const booked = bookingSchema.parse(answer).data;
      return {
        uid: booked.uid,
        startIso: new Date(booked.start).toISOString(),
        endIso: new Date(booked.end).toISOString(),
        meetingUrl: booked.meetingUrl ?? null,
      };
    },
  };
}

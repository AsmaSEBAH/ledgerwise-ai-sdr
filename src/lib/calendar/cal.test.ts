import { describe, expect, it } from "vitest";
import { CAL_API_VERSION_BOOKINGS, CAL_API_VERSION_SLOTS, createCalClient, parseSlots } from "./cal";

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };

/** A fake Cal.com: answers the event type lookup, slots and bookings, and remembers every request. */
function fakeCal(answers: { slots?: unknown; booking?: unknown; bookingStatus?: number }) {
  const calls: Call[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>));
    calls.push({ url, method: init?.method ?? "GET", headers, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
    if (url.includes("/event-types")) return json({ data: [{ id: 42, title: "Intro call", lengthInMinutes: 30 }] });
    if (url.includes("/slots")) return json(answers.slots ?? { status: "success", data: {} });
    if (url.includes("/bookings")) return json(answers.booking ?? { error: "no answer set" }, answers.bookingStatus ?? 201);
    return json({}, 404);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const config = { apiKey: "test-key-not-real", username: "demo", eventSlug: "intro" };

describe("parseSlots", () => {
  it("reads strings and { start } objects, sorted, as UTC", () => {
    const body = { data: { "2026-12-08": [{ start: "2026-12-08T11:00:00.000-05:00" }, "2026-12-08T09:00:00.000-05:00"], "2026-12-07": ["2026-12-07T10:00:00.000-05:00"] } };
    expect(parseSlots(body)).toEqual(["2026-12-07T15:00:00.000Z", "2026-12-08T14:00:00.000Z", "2026-12-08T16:00:00.000Z"]);
  });

  it("drops invalid dates and rejects an answer of the wrong shape", () => {
    expect(parseSlots({ data: { a: ["nonsense"] } })).toEqual([]);
    expect(() => parseSlots({ nope: true })).toThrow();
  });
});

describe("createCalClient", () => {
  it("asks for slots of the event type, with the slots version header and the key in a header", async () => {
    const { calls, fetchImpl } = fakeCal({ slots: { status: "success", data: { "2026-12-08": [{ start: "2026-12-08T11:00:00.000-05:00" }] } } });
    const slots = await createCalClient(config, fetchImpl).freeSlots(new Date("2026-12-07T00:00:00Z"), new Date("2026-12-21T00:00:00Z"));
    expect(slots).toEqual(["2026-12-08T16:00:00.000Z"]);
    const request = calls.find((call) => call.url.includes("/slots"))!;
    expect(request.url).toContain("eventTypeId=42");
    expect(request.url).toContain("timeZone=America%2FNew_York");
    expect(request.url).not.toContain("test-key-not-real");
    expect(request.headers["cal-api-version"]).toBe(CAL_API_VERSION_SLOTS);
    expect(request.headers.Authorization).toBe("Bearer test-key-not-real");
  });

  it("books with the attendee given (the demo address) and the bookings version header", async () => {
    const { calls, fetchImpl } = fakeCal({ booking: { status: "success", data: { uid: "abc123", start: "2026-12-08T16:00:00.000Z", end: "2026-12-08T16:30:00.000Z", meetingUrl: "https://app.cal.com/video/abc123" } } });
    const booked = await createCalClient(config, fetchImpl).book({ startIso: "2026-12-08T16:00:00.000Z", name: "Jane Doe", email: "demo@example.com" });
    expect(booked).toEqual({ uid: "abc123", startIso: "2026-12-08T16:00:00.000Z", endIso: "2026-12-08T16:30:00.000Z", meetingUrl: "https://app.cal.com/video/abc123" });
    const request = calls.find((call) => call.url.endsWith("/bookings"))!;
    expect(request.method).toBe("POST");
    expect(request.headers["cal-api-version"]).toBe(CAL_API_VERSION_BOOKINGS);
    expect(request.body).toMatchObject({ start: "2026-12-08T16:00:00.000Z", eventTypeId: 42, attendee: { name: "Jane Doe", email: "demo@example.com", timeZone: "America/New_York" } });
  });

  it("explains a refused booking in one line, without the key", async () => {
    const { fetchImpl } = fakeCal({ booking: { error: { message: "no_available_users_found_error" } }, bookingStatus: 400 });
    const attempt = createCalClient(config, fetchImpl).book({ startIso: "2026-12-08T16:00:00.000Z", name: "Jane", email: "demo@example.com" });
    await expect(attempt).rejects.toThrow(/HTTP 400.*no_available_users_found_error/);
    await expect(attempt).rejects.not.toThrow(/test-key-not-real/);
  });

  it("looks the event type up once", async () => {
    const { calls, fetchImpl } = fakeCal({});
    const client = createCalClient(config, fetchImpl);
    await client.freeSlots(new Date(), new Date());
    await client.freeSlots(new Date(), new Date());
    expect(calls.filter((call) => call.url.includes("/event-types"))).toHaveLength(1);
  });
});

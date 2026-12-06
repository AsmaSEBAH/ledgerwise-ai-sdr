import { describe, expect, it } from "vitest";
import { findEventType } from "./event-type";

/** A fake fetch that records the URL it was called with and answers with the given JSON. */
function fakeFetch(body: unknown, status = 200) {
  const calls: { url: string; headers: Record<string, string> }[] = [];
  const impl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), headers: init?.headers as Record<string, string> });
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  return { impl, calls };
}

const eventType = { id: 123, title: "Intro call", slug: "intro", lengthInMinutes: 30 };

describe("findEventType", () => {
  it("finds the event type by username + slug and sends the key in a header", async () => {
    const { impl, calls } = fakeFetch({ status: "success", data: [eventType] });
    const result = await findEventType({ apiKey: "cal_secret", username: "asma", eventSlug: "intro" }, impl);
    expect(result).toEqual({ id: 123, title: "Intro call", lengthInMinutes: 30 });
    expect(calls[0].url).toBe("https://api.cal.com/v2/event-types?username=asma&eventSlug=intro");
    expect(calls[0].url).not.toContain("cal_secret"); // keys never go in URLs
    expect(calls[0].headers.Authorization).toBe("Bearer cal_secret");
    expect(calls[0].headers["cal-api-version"]).toBe("2026-06-12");
  });

  it("uses the numeric ID when it is set", async () => {
    const { impl, calls } = fakeFetch({ status: "success", data: eventType });
    await findEventType({ apiKey: "k", username: "asma", eventSlug: "intro", eventTypeId: "123" }, impl);
    expect(calls[0].url).toBe("https://api.cal.com/v2/event-types/123");
  });

  it("explains a missing event type in plain English", async () => {
    const { impl } = fakeFetch({ status: "success", data: [] });
    await expect(findEventType({ apiKey: "k", username: "asma", eventSlug: "nope" }, impl)).rejects.toThrow(
      /no event type with the slug "nope"/,
    );
  });

  it("says which settings are missing", async () => {
    await expect(findEventType({ apiKey: "k", username: "asma" })).rejects.toThrow("CAL_EVENT_SLUG");
    await expect(findEventType({})).rejects.toThrow("CAL_API_KEY");
  });

  it("rejects an event type ID that is a link when there is no slug to fall back on", async () => {
    await expect(
      findEventType({ apiKey: "k", eventTypeId: "app.cal.com/event-types/123" }),
    ).rejects.toThrow(/full link/);
  });

  it("ignores a malformed optional ID when username + slug work, and says so", async () => {
    const { impl, calls } = fakeFetch({ status: "success", data: [eventType] });
    const result = await findEventType(
      { apiKey: "k", username: "asma", eventSlug: "intro", eventTypeId: "app.cal.com/event-types/123" },
      impl,
    );
    expect(result.id).toBe(123);
    expect(result.note).toMatch(/ignored/);
    expect(calls[0].url).toContain("eventSlug=intro");
  });

  it("reports an HTTP error", async () => {
    const { impl } = fakeFetch({ message: "Invalid API key" }, 401);
    await expect(findEventType({ apiKey: "k", username: "a", eventSlug: "b" }, impl)).rejects.toThrow(
      /HTTP 401/,
    );
  });
});

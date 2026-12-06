import { describe, expect, it } from "vitest";
import { clientIp, hashIp, LOGIN_WINDOW_MS, loginLimit, MAX_FAILED_LOGINS, waitMessage, wrongPasswordMessage } from "./login-limit";

const now = new Date("2026-12-06T12:00:00Z");
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

describe("loginLimit", () => {
  it("allows a first try, with all the tries left", () => {
    expect(loginLimit([], now)).toEqual({ blocked: false, triesLeft: MAX_FAILED_LOGINS });
  });

  it("allows up to 4 failures, then blocks on the 5th", () => {
    expect(loginLimit([1, 2, 3, 4].map(minutesAgo), now)).toEqual({ blocked: false, triesLeft: 1 });
    expect(loginLimit([1, 2, 3, 4, 5].map(minutesAgo), now).blocked).toBe(true);
  });

  it("says how long to wait: until the oldest failure leaves the 10-minute window", () => {
    // Failures 9, 7, 5, 3 and 1 minutes ago: the oldest leaves the window in 1 minute.
    expect(loginLimit([9, 7, 5, 3, 1].map(minutesAgo), now)).toEqual({ blocked: true, minutes: 1 });
    // All five just now: about 10 minutes.
    expect(loginLimit([0, 0, 0, 0, 0].map(minutesAgo), now)).toEqual({ blocked: true, minutes: 10 });
  });

  it("lets a visitor try again once the oldest failure has aged out", () => {
    const later = new Date(now.getTime() + 2 * 60_000);
    expect(loginLimit([9, 7, 5, 3, 1].map(minutesAgo), later)).toEqual({ blocked: false, triesLeft: 1 });
  });

  it("ignores failures older than the window", () => {
    expect(loginLimit([11, 12, 30, 60, 600].map(minutesAgo), now)).toEqual({ blocked: false, triesLeft: 5 });
  });

  it("counts a failure that is exactly at the edge of the window as already gone", () => {
    expect(loginLimit([new Date(now.getTime() - LOGIN_WINDOW_MS), ...[1, 2, 3, 4].map(minutesAgo)], now)).toEqual({ blocked: false, triesLeft: 1 });
  });

  it("waits longer when more than the limit was recorded at once", () => {
    // Seven failures: the wait lasts until the third-oldest leaves, so that fewer than 5 remain.
    const result = loginLimit([9, 8, 7, 4, 3, 2, 1].map(minutesAgo), now);
    expect(result).toEqual({ blocked: true, minutes: 3 });
  });

  it("does not count a time in the future (a clock difference)", () => {
    expect(loginLimit([new Date(now.getTime() + 60_000)], now)).toEqual({ blocked: false, triesLeft: 5 });
  });
});

describe("messages", () => {
  it("tells a visitor who has to wait, in plain words and with the right singular", () => {
    expect(waitMessage(1)).toBe("Too many wrong passwords. For safety, please wait about 1 minute and try again.");
    expect(waitMessage(7)).toContain("about 7 minutes");
  });

  it("only mentions the tries left when they are running low", () => {
    expect(wrongPasswordMessage({ blocked: false, triesLeft: 4 })).toBe("That email and password don't match. Please try again.");
    expect(wrongPasswordMessage({ blocked: false, triesLeft: 2 })).toContain("2 tries left");
    expect(wrongPasswordMessage({ blocked: false, triesLeft: 1 })).toContain("1 try left");
    expect(wrongPasswordMessage({ blocked: true, minutes: 10 })).toBe(waitMessage(10));
  });
});

describe("clientIp", () => {
  const headers = (values: Record<string, string>) => ({ get: (name: string) => values[name] ?? null });

  it("takes the first address of x-forwarded-for", () => {
    expect(clientIp(headers({ "x-forwarded-for": "203.0.113.7, 10.0.0.1" }))).toBe("203.0.113.7");
  });

  it("falls back to x-real-ip, then to one shared bucket", () => {
    expect(clientIp(headers({ "x-real-ip": "198.51.100.4" }))).toBe("198.51.100.4");
    expect(clientIp(headers({}))).toBe("unknown");
    expect(clientIp(headers({ "x-forwarded-for": "  " }))).toBe("unknown");
  });
});

describe("hashIp", () => {
  it("gives the same value for the same visitor and a different one for another, and hides the address", () => {
    const a = hashIp("203.0.113.7", "secret-one");
    expect(hashIp("203.0.113.7", "secret-one")).toBe(a);
    expect(hashIp("203.0.113.8", "secret-one")).not.toBe(a);
    expect(hashIp("203.0.113.7", "secret-two")).not.toBe(a);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(a).not.toContain("203");
  });
});

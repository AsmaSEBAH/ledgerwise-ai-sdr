import { UnsecuredJWT } from "jose";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SESSION_MAX_AGE_SECONDS, signSessionToken, verifySessionToken } from "./token";

// Test-only secrets (at least 32 characters). The real one lives in AUTH_SECRET.
const SECRET = "test-secret-0123456789-abcdefghijklmnop";
const OTHER_SECRET = "other-secret-0123456789-abcdefghijklmn";
const session = { userId: 1, email: "team@ledgerwise.test" };

afterEach(() => {
  vi.useRealTimers();
});

describe("session token", () => {
  it("accepts a valid token and returns the session", async () => {
    const token = await signSessionToken(session, SECRET);
    expect(await verifySessionToken(token, SECRET)).toEqual(session);
  });

  it("rejects a token older than 7 days", async () => {
    // Only the clock is faked; everything else runs for real.
    vi.useFakeTimers({ toFake: ["Date"] });
    const signedAt = new Date("2026-01-01T00:00:00Z").getTime();
    vi.setSystemTime(signedAt);
    const token = await signSessionToken(session, SECRET);

    vi.setSystemTime(signedAt + (SESSION_MAX_AGE_SECONDS - 60) * 1000);
    expect(await verifySessionToken(token, SECRET)).toEqual(session); // one minute before expiry

    vi.setSystemTime(signedAt + (SESSION_MAX_AGE_SECONDS + 60) * 1000);
    expect(await verifySessionToken(token, SECRET)).toBeNull(); // one minute after expiry
  });

  it("rejects a token whose content was changed", async () => {
    const token = await signSessionToken(session, SECRET);
    const [header, body, signature] = token.split(".");
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    const forgedBody = Buffer.from(JSON.stringify({ ...payload, userId: 2 })).toString("base64url");

    expect(await verifySessionToken(`${header}.${forgedBody}.${signature}`, SECRET)).toBeNull();
  });

  it("rejects a token with a damaged signature", async () => {
    const token = await signSessionToken(session, SECRET);
    const [header, body, signature] = token.split(".");
    // Change the first character: the last one partly holds padding bits that decoders
    // ignore, so changing it can leave the signature bytes identical (a flaky test).
    const damaged = (signature[0] === "A" ? "B" : "A") + signature.slice(1);
    expect(await verifySessionToken(`${header}.${body}.${damaged}`, SECRET)).toBeNull();
  });

  it("rejects a token signed with another secret", async () => {
    const token = await signSessionToken(session, OTHER_SECRET);
    expect(await verifySessionToken(token, SECRET)).toBeNull();
  });

  it("rejects an unsigned token (alg: none)", async () => {
    const unsigned = new UnsecuredJWT({ ...session }).setIssuedAt().setExpirationTime("1h").encode();
    expect(await verifySessionToken(unsigned, SECRET)).toBeNull();
  });

  it("treats a missing token, a missing secret or garbage as logged out", async () => {
    const token = await signSessionToken(session, SECRET);
    expect(await verifySessionToken(undefined, SECRET)).toBeNull();
    expect(await verifySessionToken(token, undefined)).toBeNull();
    expect(await verifySessionToken("not-a-token", SECRET)).toBeNull();
  });

  it("refuses to sign with a secret that is too short", async () => {
    await expect(signSessionToken(session, "too-short")).rejects.toThrow(/at least 32/);
  });
});

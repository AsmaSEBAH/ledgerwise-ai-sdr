import { describe, expect, it } from "vitest";
import { deriveInboundSecret, isValidInboundSecret } from "./inbound-secret";

describe("inbound secret", () => {
  const authSecret = "a-long-test-secret-that-is-not-real-0123456789";

  it("is the same every time and different for another AUTH_SECRET", () => {
    expect(deriveInboundSecret(authSecret)).toBe(deriveInboundSecret(authSecret));
    expect(deriveInboundSecret(authSecret)).not.toBe(deriveInboundSecret(`${authSecret}x`));
  });

  it("does not contain AUTH_SECRET", () => {
    expect(deriveInboundSecret(authSecret)).not.toContain(authSecret);
  });

  it("accepts the right secret and nothing else", () => {
    const right = deriveInboundSecret(authSecret);
    expect(isValidInboundSecret(right, authSecret)).toBe(true);
    expect(isValidInboundSecret(`${right.slice(0, -1)}0`, authSecret)).toBe(false);
    expect(isValidInboundSecret(right.slice(0, 10), authSecret)).toBe(false);
    expect(isValidInboundSecret(authSecret, authSecret)).toBe(false);
    expect(isValidInboundSecret("", authSecret)).toBe(false);
    expect(isValidInboundSecret(null, authSecret)).toBe(false);
  });

  it("refuses everything when AUTH_SECRET is not set", () => {
    expect(isValidInboundSecret(deriveInboundSecret(authSecret), undefined)).toBe(false);
  });
});

import { describe, expect, it } from "vitest";
import { isPublicPath } from "./routes";

describe("isPublicPath", () => {
  it("lets anyone open the login page, the health check and the inbound-mail address", () => {
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/api/health")).toBe(true);
    expect(isPublicPath("/api/inbound")).toBe(true); // protected by its own secret header
  });

  it("protects every app page and every other API route", () => {
    const protectedPaths = [
      "/",
      "/leads",
      "/review",
      "/conversations",
      "/calls",
      "/settings",
      "/api/anything",
      "/api/health/extra",
      "/api/inbound/extra",
      "/login/extra",
    ];
    for (const path of protectedPaths) {
      expect(isPublicPath(path), path).toBe(false);
    }
  });
});

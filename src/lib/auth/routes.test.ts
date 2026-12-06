import { describe, expect, it } from "vitest";
import { isPublicPath } from "./routes";

describe("isPublicPath", () => {
  it("lets anyone open the login page and the health check", () => {
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/api/health")).toBe(true);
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
      "/login/extra",
    ];
    for (const path of protectedPaths) {
      expect(isPublicPath(path), path).toBe(false);
    }
  });
});

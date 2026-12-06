import { getRedirectUrl, unstable_doesMiddlewareMatch } from "next/experimental/testing/server";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SESSION_COOKIE, signSessionToken } from "@/lib/auth/token";
import { config, proxy } from "./proxy";

const SECRET = "test-secret-0123456789-abcdefghijklmnop"; // test-only
const BASE = "http://localhost:3000";
const APP_PAGES = ["/", "/leads", "/review", "/conversations", "/calls", "/settings"];

beforeEach(() => {
  vi.stubEnv("AUTH_SECRET", SECRET);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

function request(path: string, token?: string) {
  const headers = token ? { cookie: `${SESSION_COOKIE}=${token}` } : undefined;
  return new NextRequest(`${BASE}${path}`, { headers });
}

describe("proxy matcher", () => {
  it("runs on pages, API routes and the login page", () => {
    for (const url of [...APP_PAGES, "/login", "/api/health", "/api/other", "/leads/acme.com"]) {
      expect(unstable_doesMiddlewareMatch({ config, url }), url).toBe(true);
    }
  });

  it("skips Next.js build files and static files", () => {
    for (const url of ["/_next/static/chunks/app.js", "/_next/image", "/favicon.ico", "/file.svg", "/robots.txt"]) {
      expect(unstable_doesMiddlewareMatch({ config, url }), url).toBe(false);
    }
  });
});

describe("proxy", () => {
  it("sends logged-out visitors of every app page to /login", async () => {
    for (const path of APP_PAGES) {
      expect(getRedirectUrl(await proxy(request(path))), path).toBe(`${BASE}/login`);
    }
  });

  it("shows the login page and the health check to logged-out visitors", async () => {
    expect(getRedirectUrl(await proxy(request("/login")))).toBeNull();
    expect(getRedirectUrl(await proxy(request("/api/health")))).toBeNull();
  });

  it("answers other logged-out API calls with 401 instead of a redirect", async () => {
    const response = await proxy(request("/api/anything"));
    expect(response.status).toBe(401);
  });

  it("lets signed-in users through and skips the login form for them", async () => {
    const token = await signSessionToken({ userId: 1, email: "team@ledgerwise.test" }, SECRET);
    const page = await proxy(request("/leads", token));
    expect(getRedirectUrl(page)).toBeNull();
    expect(page.headers.get("x-middleware-next")).toBe("1"); // NextResponse.next()
    expect(getRedirectUrl(await proxy(request("/login", token)))).toBe(`${BASE}/`);
  });

  it("treats a cookie signed with another secret as logged out", async () => {
    const forged = await signSessionToken(
      { userId: 1, email: "team@ledgerwise.test" },
      "attacker-secret-0123456789-abcdefghijk",
    );
    expect(getRedirectUrl(await proxy(request("/leads", forged)))).toBe(`${BASE}/login`);
  });
});

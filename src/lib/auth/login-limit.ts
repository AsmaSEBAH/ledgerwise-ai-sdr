// A simple limit on wrong passwords: 5 failed tries in 10 minutes per visitor address, then a wait.
// Pure functions (the database part is in login-attempts.ts), so the rule is easy to test.
//
// Why per address and not per account: there is one shared team login, so a limit per account would
// let anyone lock the whole team out of their own app.
import { createHmac } from "node:crypto";

export const MAX_FAILED_LOGINS = 5;
export const LOGIN_WINDOW_MS = 10 * 60 * 1000;

export type LoginLimit = { blocked: false; triesLeft: number } | { blocked: true; minutes: number };

/**
 * Whether another try is allowed. `failures` are the times of this visitor's wrong passwords; only
 * the ones inside the window count, and they age out by themselves, which ends the wait.
 */
export function loginLimit(failures: Date[], now: Date): LoginLimit {
  const recent = failures
    .map((time) => time.getTime())
    .filter((time) => time > now.getTime() - LOGIN_WINDOW_MS && time <= now.getTime())
    .sort((a, b) => a - b);
  if (recent.length < MAX_FAILED_LOGINS) return { blocked: false, triesLeft: MAX_FAILED_LOGINS - recent.length };
  // The wait ends when enough old failures have left the window for one try to be allowed again.
  const free = recent[recent.length - MAX_FAILED_LOGINS] + LOGIN_WINDOW_MS;
  return { blocked: true, minutes: Math.max(1, Math.ceil((free - now.getTime()) / 60_000)) };
}

/** The friendly message for a visitor who has to wait. */
export function waitMessage(minutes: number): string {
  return `Too many wrong passwords. For safety, please wait about ${minutes} minute${minutes === 1 ? "" : "s"} and try again.`;
}

/** The message after a wrong password. It says how many tries are left only when that is getting low. */
export function wrongPasswordMessage(limit: LoginLimit): string {
  if (limit.blocked) return waitMessage(limit.minutes);
  const base = "That email and password don't match. Please try again.";
  return limit.triesLeft <= 2 ? `${base} You have ${limit.triesLeft} ${limit.triesLeft === 1 ? "try" : "tries"} left before a short wait.` : base;
}

/**
 * The visitor's address, from the headers the host adds. Vercel sets x-forwarded-for itself and does
 * not pass on a value the visitor sent, so the first entry is the real address there. Without a
 * header (a local server) every visitor shares one bucket called "unknown".
 */
export function clientIp(headers: { get(name: string): string | null }): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip")?.trim() || "unknown";
}

/**
 * What is stored instead of the address: a keyed hash, so the audit log never holds a visitor's IP
 * and the same visitor still gets the same value. 16 hex characters are plenty to tell visitors apart.
 */
export function hashIp(ip: string, secret: string): string {
  return createHmac("sha256", secret).update(`login:${ip}`).digest("hex").slice(0, 16);
}

import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { LOGIN_PATH } from "./routes";
import {
  SESSION_COOKIE,
  SESSION_MAX_AGE_SECONDS,
  signSessionToken,
  verifySessionToken,
  type SessionPayload,
} from "./token";

export async function createSession(session: SessionPayload): Promise<void> {
  const secret = process.env.AUTH_SECRET;
  if (!secret) throw new Error("AUTH_SECRET is not set");
  const token = await signSessionToken(session, secret);

  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE, token, {
    httpOnly: true, // page JavaScript cannot read it
    secure: process.env.NODE_ENV === "production", // HTTPS only on the live site; plain http works locally
    sameSite: "lax", // not sent with requests that other websites start (basic CSRF protection)
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

/** The signed-in user, or null. */
export async function getSession(): Promise<SessionPayload | null> {
  const cookieStore = await cookies();
  return verifySessionToken(cookieStore.get(SESSION_COOKIE)?.value, process.env.AUTH_SECRET);
}

/**
 * The check that pages, data functions and server actions call before doing anything.
 * The proxy already checks every request; this second check sits next to the data.
 * cache() runs it at most once per request.
 */
export const requireSession = cache(async (): Promise<SessionPayload> => {
  const session = await getSession();
  if (!session) redirect(LOGIN_PATH);
  return session;
});

export async function deleteSession(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE);
}

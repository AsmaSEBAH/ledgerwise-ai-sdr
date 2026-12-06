import { SignJWT, jwtVerify } from "jose";
import { z } from "zod";

// The session is a signed token stored in a cookie, so there is no sessions table.
// HS256 = an HMAC signature made with AUTH_SECRET: anyone can read the token,
// but nobody can change it or create one without the secret.
export const SESSION_COOKIE = "lw_session";
export const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60; // 7 days

// A short secret would make the signature easier to brute-force.
export const MIN_SECRET_LENGTH = 32;

const sessionSchema = z.object({
  userId: z.number().int().positive(),
  email: z.email(),
});

export type SessionPayload = z.infer<typeof sessionSchema>;

function toKey(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

export async function signSessionToken(payload: SessionPayload, secret: string): Promise<string> {
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`AUTH_SECRET must be at least ${MIN_SECRET_LENGTH} characters long`);
  }
  return new SignJWT({ userId: payload.userId, email: payload.email })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_MAX_AGE_SECONDS}s`)
    .sign(toKey(secret));
}

/**
 * Returns the session when the token was signed with this secret and has not expired.
 * Returns null in every other case (missing, expired, tampered, wrong secret, not a token).
 * Never throws, so callers can treat "no valid session" as "logged out".
 */
export async function verifySessionToken(
  token: string | undefined,
  secret: string | undefined,
): Promise<SessionPayload | null> {
  if (!token || !secret || secret.length < MIN_SECRET_LENGTH) return null;
  try {
    const { payload } = await jwtVerify(token, toKey(secret), { algorithms: ["HS256"] });
    const parsed = sessionSchema.safeParse(payload);
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

import { compare, hash } from "bcryptjs";

// bcrypt work factor. 12 takes roughly 0.2–0.3 s per hash in pure JavaScript:
// slow enough to make password guessing expensive, fast enough for a login.
const BCRYPT_COST = 12;

// Hash of a random string that nobody knows. When someone signs in with an unknown
// email we still compare against this, so a wrong email takes as long as a wrong
// password and the response time does not reveal which emails exist.
export const DUMMY_PASSWORD_HASH =
  "$2b$12$3rilLQExP3NcOwtVUjU4lO0hiE3EPmv5Z7vOiKkm6yfpamHxesxs.";

export function hashPassword(password: string): Promise<string> {
  return hash(password, BCRYPT_COST);
}

export function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  return compare(password, passwordHash);
}

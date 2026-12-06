export const LOGIN_PATH = "/login";

// The only addresses anyone can open without signing in. Static files are
// excluded earlier, by the matcher in src/proxy.ts. Everything else needs a session.
// /api/inbound is where a mailbox delivers a prospect's reply: it has no session, so the route
// itself refuses anything without the secret header (see src/lib/reply/inbound-secret.ts).
const PUBLIC_PATHS = [LOGIN_PATH, "/api/health", "/api/inbound"];

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.includes(pathname);
}

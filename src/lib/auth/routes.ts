export const LOGIN_PATH = "/login";

// The only addresses anyone can open without signing in. Static files are
// excluded earlier, by the matcher in src/proxy.ts. Everything else needs a session.
const PUBLIC_PATHS = [LOGIN_PATH, "/api/health"];

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATHS.includes(pathname);
}

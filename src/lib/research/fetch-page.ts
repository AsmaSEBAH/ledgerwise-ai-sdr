import "server-only";
import { normalizeDomain } from "./domain";

// Fetches a page directly (free, no Tavily credit). Used for a brand's own website: the home page
// HTML (needed for the Shopify check and to find the About page), the About page and
// /products.json. We say who we are in the User-Agent and never pretend to be a browser.

const USER_AGENT = "Mozilla/5.0 (compatible; LedgerwiseResearchBot/1.0; demo research, low volume)";
const TIMEOUT_MS = 15_000;
const MAX_CHARS = 2_000_000; // a home page bigger than this is not worth reading whole

export type DirectFetch =
  | { ok: true; status: number; body: string; finalUrl: string; contentType: string }
  | { ok: false; error: string };

/** Only public http(s) addresses with a real host name: never an IP address or localhost. */
export function isFetchableUrl(url: string): boolean {
  try {
    const parsed = new URL(url);
    return (parsed.protocol === "https:" || parsed.protocol === "http:") && normalizeDomain(url) !== null;
  } catch {
    return false;
  }
}

export async function fetchDirect(url: string): Promise<DirectFetch> {
  if (!isFetchableUrl(url)) return { ok: false, error: "not a public web address" };
  try {
    const response = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/json;q=0.9,*/*;q=0.5" },
      redirect: "follow",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    // A redirect could lead anywhere: check the final address too.
    if (!isFetchableUrl(response.url)) return { ok: false, error: "redirected to an address we do not fetch" };
    const contentType = response.headers.get("content-type") ?? "";
    if (!response.ok) return { ok: false, error: `HTTP ${response.status}` };
    if (!/text\/html|application\/(xhtml\+xml|json)|text\/plain/i.test(contentType)) {
      return { ok: false, error: `not a web page (${contentType || "unknown type"})` };
    }
    const body = (await response.text()).slice(0, MAX_CHARS);
    return { ok: true, status: response.status, body, finalUrl: response.url, contentType };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { ok: false, error: message.slice(0, 150) };
  }
}

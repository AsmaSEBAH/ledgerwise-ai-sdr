import "server-only";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { sourcePages } from "@/lib/db/schema";
import { fetchDirect } from "./fetch-page";
import { extractTitle, findAboutUrl, GUESSED_ABOUT_PATHS, htmlToText } from "./html-text";
import { tavilyExtract } from "./tavily";

// Loads the pages we research a company from, and saves their text in source_pages.
// That saved text is the ONLY thing quotes are verified against.

/** Who wrote the page decides how strictly quotes are checked (see verify-quote.ts). */
export type PageKind = "own_site" | "job_post" | "article" | "search_result";

export type LoadedPage = {
  url: string;
  title: string | null;
  text: string;
  kind: PageKind;
  publishedAt: Date | null;
};

const MIN_TEXT_CHARS = 200; // less than this is an empty shell (a page built by JavaScript, a block page)
const MAX_SAVED_CHARS = 200_000;

type SaveInput = {
  url: string;
  title: string | null;
  text: string;
  fetchMethod: "tavily_extract" | "tavily_search" | "direct";
  publishedAt: Date | null;
};

/** Saves a page's text once. If the URL is already saved, the saved text wins (it is what we quoted). */
export async function savePage(input: SaveInput): Promise<{ title: string | null; text: string; publishedAt: Date | null }> {
  const db = getDb();
  await db
    .insert(sourcePages)
    .values({ ...input, text: input.text.slice(0, MAX_SAVED_CHARS) })
    .onConflictDoNothing();
  const [row] = await db
    .select({ title: sourcePages.title, text: sourcePages.text, publishedAt: sourcePages.publishedAt })
    .from(sourcePages)
    .where(eq(sourcePages.url, input.url))
    .limit(1);
  return row;
}

async function savedPage(url: string) {
  const [row] = await getDb()
    .select({ title: sourcePages.title, text: sourcePages.text, publishedAt: sourcePages.publishedAt })
    .from(sourcePages)
    .where(eq(sourcePages.url, url))
    .limit(1);
  return row;
}

/** A page we saved before, WITHOUT fetching anything. Null when it was never saved. */
export async function loadSavedPage(url: string, kind: PageKind): Promise<LoadedPage | null> {
  const existing = await savedPage(url);
  return existing ? { url, kind, title: existing.title, text: existing.text, publishedAt: existing.publishedAt } : null;
}

async function viaDirect(url: string): Promise<SaveInput | null> {
  const fetched = await fetchDirect(url);
  if (!fetched.ok || !/html/i.test(fetched.contentType)) return null;
  const text = htmlToText(fetched.body);
  if (text.length < MIN_TEXT_CHARS) return null;
  return { url, title: extractTitle(fetched.body), text, fetchMethod: "direct", publishedAt: null };
}

async function viaTavily(url: string): Promise<SaveInput | null> {
  const outcome = (await tavilyExtract([url])).get(url);
  if (!outcome?.ok || outcome.text.trim().length < MIN_TEXT_CHARS) return null;
  return { url, title: null, text: outcome.text, fetchMethod: "tavily_extract", publishedAt: null };
}

/**
 * The text of one page: from source_pages if we already have it, otherwise fetched and saved.
 * A company's own pages are fetched directly first (free); other people's pages (articles, job
 * posts) go through Tavily first, which is better at pulling the main text out of busy pages.
 * Each way falls back to the other. Returns null when neither gives usable text.
 */
export async function loadPage(
  url: string,
  kind: PageKind,
  publishedAt: Date | null = null,
  options: { directOnly?: boolean } = {},
): Promise<LoadedPage | null> {
  const existing = await savedPage(url);
  if (existing) return { url, kind, title: existing.title, text: existing.text, publishedAt: existing.publishedAt ?? publishedAt };

  const order = options.directOnly ? [viaDirect] : kind === "own_site" ? [viaDirect, viaTavily] : [viaTavily, viaDirect];
  for (const method of order) {
    const input = await method(url).catch(() => null);
    if (input) {
      const saved = await savePage({ ...input, publishedAt });
      return { url, kind, title: saved.title, text: saved.text, publishedAt: saved.publishedAt };
    }
  }
  return null;
}

export type Homepage = { page: LoadedPage; html: string | null; origin: string };

/**
 * The company's home page. We need its HTML (Shopify markers, the link to the About page), so it
 * is fetched directly; if the site blocks us, Tavily gives at least the text.
 */
export async function loadHomepage(domain: string): Promise<Homepage | null> {
  for (const url of [`https://${domain}/`, `https://www.${domain}/`]) {
    const fetched = await fetchDirect(url);
    if (!fetched.ok || !/html/i.test(fetched.contentType)) continue;
    const text = htmlToText(fetched.body);
    const origin = new URL(fetched.finalUrl).origin;
    if (text.length >= MIN_TEXT_CHARS) {
      const saved = await savePage({ url, title: extractTitle(fetched.body), text, fetchMethod: "direct", publishedAt: null });
      return { page: { url, kind: "own_site", title: saved.title, text: saved.text, publishedAt: null }, html: fetched.body, origin };
    }
    // The page loaded but has almost no text (built by JavaScript): keep the HTML, try Tavily for text.
    const page = await loadPage(url, "own_site");
    if (page) return { page, html: fetched.body, origin };
  }
  const page = await loadPage(`https://${domain}/`, "own_site");
  return page ? { page, html: null, origin: `https://${domain}` } : null;
}

/** The About page: the link on the home page if there is one, otherwise the usual addresses. */
export async function loadAboutPage(home: Homepage): Promise<LoadedPage | null> {
  const linked = home.html ? findAboutUrl(home.html, home.page.url) : null;
  const candidates = linked
    ? [{ url: linked, directOnly: false }]
    : // Guessed addresses often do not exist: try them directly only (free), never through Tavily.
      GUESSED_ABOUT_PATHS.map((path) => ({ url: `${home.origin}${path}`, directOnly: true }));
  for (const { url, directOnly } of candidates) {
    const page = await loadPage(url, "own_site", null, { directOnly });
    // A site that answers every address with its home page has no real About page.
    if (page && page.text !== home.page.text) return page;
  }
  return null;
}

// Turns a web page's HTML into plain text we can save and quote from, and finds a site's
// "About" page. Small and simple on purpose (no HTML parser dependency): if the text is a little
// rough, quotes are simply not found and get rejected, which is the safe direction.

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
  ndash: "–", mdash: "—", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
  hellip: "…", copy: "©", reg: "®", trade: "™", bull: "•", middot: "·",
};

function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === "#") {
      const code = body[1].toLowerCase() === "x" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? whole;
  });
}

const BLOCK_TAGS =
  "address|article|aside|blockquote|br|dd|div|dl|dt|figcaption|footer|form|h[1-6]|header|hr|li|main|nav|ol|p|section|table|td|th|tr|ul";

export function htmlToText(html: string): string {
  const text = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|template|iframe)\b[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(new RegExp(`</?(?:${BLOCK_TAGS})\\b[^>]*>`, "gi"), "\n")
    // Inline tags (<b>, <a>, <span>) vanish without leaving a gap: "<b>candles</b>." must read
    // "candles.", not "candles .", or a correct quote would fail to match the page.
    .replace(/<[^>]+>/g, "");
  return decodeEntities(text)
    .replace(/[ \t\f\v ]+/g, " ")
    .replace(/ *\n[ \n]*/g, "\n")
    .trim();
}

export function extractTitle(html: string): string | null {
  const match = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = match ? decodeEntities(match[1]).replace(/\s+/g, " ").trim() : "";
  return title || null;
}

/** The site name a page declares for link previews (og:site_name), decoded. */
export function extractSiteName(html: string): string | null {
  const match = html.match(/<meta[^>]+property=["']og:site_name["'][^>]*content=["']([^"']+)["']/i);
  return match ? decodeEntities(match[1]).trim() || null : null;
}

const ABOUT_PATTERN = /about|our[- ]story|\bstory\b|our[- ]mission|who[- ]we[- ]are|our[- ]company/i;

/** Resolves a link against the page address. Returns null for links that are not web pages. */
function resolveHttpUrl(href: string, base: string): URL | null {
  if (/^(#|mailto:|tel:|javascript:)/i.test(href.trim())) return null;
  try {
    const url = new URL(href, base);
    return url.protocol === "http:" || url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/**
 * The first link on the page that looks like the site's own "About" page, or null.
 * Links to other websites are ignored.
 */
export function findAboutUrl(html: string, baseUrl: string): string | null {
  const base = new URL(baseUrl);
  let best: { url: URL; score: number } | null = null;

  for (const match of html.matchAll(/<a\b[^>]*?href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    const url = resolveHttpUrl(match[1], baseUrl);
    if (!url || url.hostname.replace(/^www\./, "") !== base.hostname.replace(/^www\./, "")) continue;
    if (url.pathname === "/" || url.pathname === base.pathname) continue;

    const linkText = decodeEntities(match[2].replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
    // A link whose address says "about" is a better sign than one whose text only says it.
    const score = (ABOUT_PATTERN.test(url.pathname) ? 2 : 0) + (ABOUT_PATTERN.test(linkText) ? 1 : 0);
    if (score > 0 && (!best || score > best.score)) best = { url, score };
  }
  if (!best) return null;
  best.url.hash = "";
  return best.url.toString();
}

/** Where to look for an About page when the home page has no link to one. */
export const GUESSED_ABOUT_PATHS = ["/pages/about-us", "/pages/about", "/about", "/about-us", "/pages/our-story"];

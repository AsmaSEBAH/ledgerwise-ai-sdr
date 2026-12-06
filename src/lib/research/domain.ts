// Domain and name helpers used to deduplicate brands and to pick a brand's official website.
// Pure functions only (no database, no network), so they are easy to test.
import { extractSiteName, extractTitle } from "./html-text";

/** "https://www.Brand.com/about?x=1" → "brand.com". Returns null when the text is not a real host name. */
export function normalizeDomain(input: string): string | null {
  const text = input.trim();
  if (!text || /\s/.test(text)) return null;
  let host: string;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`);
    // "user@brand.com" or "mailto:hi@brand.com" is an email address, not a website.
    if (url.username || url.password) return null;
    host = url.hostname;
  } catch {
    return null;
  }
  host = host.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  // A real host has at least one dot and only letters, digits, dots and hyphens.
  if (!host.includes(".") || !/^[a-z0-9.-]+$/.test(host)) return null;
  // A bare IP address is never a brand's website. Refusing it also keeps our page fetcher away
  // from private network addresses (every URL is checked with this function before we fetch it).
  if (/^\d+(\.\d+){3}$/.test(host)) return null;
  return host;
}

const LEGAL_WORDS = new Set(["inc", "llc", "ltd", "corp", "corporation", "co", "company", "the"]);

/**
 * A key for "is this the same brand?": "Allbirds, Inc." and "ALLBIRDS" both give "allbirds".
 * Letters and digits only, accents removed, legal endings dropped.
 */
export function nameKey(name: string): string {
  const words = name
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "") // accents
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word && !LEGAL_WORDS.has(word));
  return words.join("");
}

// Sites that are never a brand's own website: marketplaces, social networks, job boards, news,
// company databases. A search for a brand often returns these first, and they must never be
// mistaken for the brand's site.
const BLOCKED_DOMAINS = [
  // marketplaces and big retailers
  "amazon.com", "walmart.com", "target.com", "etsy.com", "ebay.com", "aliexpress.com", "costco.com",
  "bestbuy.com", "homedepot.com", "wayfair.com", "shopify.com", "myshopify.com", "bigcommerce.com",
  // social networks and content sites
  "linkedin.com", "facebook.com", "instagram.com", "twitter.com", "x.com", "tiktok.com",
  "youtube.com", "reddit.com", "pinterest.com", "medium.com", "substack.com", "wikipedia.org",
  "linktr.ee", "google.com", "apple.com", "yelp.com", "bbb.org",
  // job boards and recruiting
  "indeed.com", "glassdoor.com", "ziprecruiter.com", "lever.co", "greenhouse.io", "ashbyhq.com",
  "workable.com", "wellfound.com", "angel.co", "builtin.com", "simplyhired.com", "monster.com",
  // news and press releases
  "techcrunch.com", "finsmes.com", "modernretail.co", "businesswire.com", "prnewswire.com",
  "globenewswire.com", "forbes.com", "bloomberg.com", "wsj.com", "nytimes.com", "reuters.com",
  "businessinsider.com", "fastcompany.com", "inc.com", "venturebeat.com", "axios.com",
  "retaildive.com", "digiday.com",
  // company databases
  "crunchbase.com", "pitchbook.com", "zoominfo.com", "rocketreach.co", "apollo.io", "owler.com",
  "tracxn.com", "craft.co", "dealroom.co", "cbinsights.com", "signalhire.com",
  // review and complaint sites (they give each brand its own page or subdomain)
  "pissedconsumer.com", "trustpilot.com", "sitejabber.com", "reviewed.com", "consumerreports.org",
  "influenster.com", "knoji.com",
  // TV fan, recap and entertainment sites: a Shark Tank recap names many brands, and its links point
  // to the recap site, not to the brands (Deviled Egg Co. was given sharktanksuccess.com this way)
  "sportskeeda.com", "distractify.com", "thecinemaholic.com", "screenrant.com", "looper.com",
  "realitytitbit.com", "abc.com", "gazettereview.com",
  // business directories and company-data sites
  "yellowpages.com", "manta.com", "dnb.com", "bizapedia.com", "opencorporates.com", "zippia.com",
  "growjo.com", "comparably.com", "datanyze.com", "leadiq.com", "theorg.com", "storeleads.app",
  "builtwith.com", "similarweb.com", "ecdb.com", "tavily.com",
];

// Whole families of sites that are never a brand's own, matched on the site's own name (subdomains
// ignored): Shark Tank and Dragons' Den fan sites (sharktanksuccess.com, sharktankblog.com,
// allsharktankproducts.com ...), and recap, review and directory sites. A list of names alone
// would always miss the next fan site.
const BLOCKED_NAME_PARTS = ["sharktank", "dragonsden", "recap", "review", "directory"];

export function isBlockedDomain(domain: string): boolean {
  if (BLOCKED_DOMAINS.some((blocked) => domain === blocked || domain.endsWith(`.${blocked}`))) return true;
  const name = siteKey(domain);
  return BLOCKED_NAME_PARTS.some((part) => name.includes(part));
}

/**
 * The registered site, without subdomains: "shop.brand.com" → "brand.com", "brand.co.uk" → "brand.co.uk".
 * Subdomains must not count: "jordan-craig.pissedconsumer.com" is a complaints site, not the brand.
 */
export function siteDomain(domain: string): string {
  const labels = domain.split(".");
  // Two-part endings such as .co.uk or .com.au keep one more label.
  const twoPartEnding = labels.length >= 3 && labels.at(-1)!.length === 2 && ["co", "com", "org", "net"].includes(labels.at(-2)!);
  return labels.slice(twoPartEnding ? -3 : -2).join(".");
}

/** The site's own name, letters and digits only: "drinkag1.com" → "drinkag1", "shop.brand.com" → "brand". */
function siteKey(domain: string): string {
  return siteDomain(domain).split(".")[0].replace(/[^a-z0-9]/g, "");
}

/** Does a search result really show this website? The model may only copy one, never invent it. */
export function websiteShownIn(domain: string, text: string): boolean {
  return text.toLowerCase().includes(domain);
}

export type SearchHit = { url: string; title?: string };

/**
 * Picks the brand's official website from search results, or null when none is convincing.
 * A result counts when it is not a blocked site AND either the site's own name (subdomains
 * ignored) contains the brand name (or the other way round), or its title does and the page is
 * the front page of a site without a subdomain.
 */
export function pickOfficialSite(
  brand: string,
  results: SearchHit[],
): { domain: string; url: string } | null {
  const brandKey = nameKey(brand);
  if (brandKey.length < 3) return null; // too short to match safely

  for (const hit of results) {
    let parsed: URL;
    try {
      parsed = new URL(hit.url);
    } catch {
      continue;
    }
    const domain = normalizeDomain(parsed.hostname);
    if (!domain || isBlockedDomain(domain)) continue;

    const key = siteKey(domain);
    const domainMatches = key.includes(brandKey) || (key.length >= 4 && brandKey.includes(key));
    const isFrontPage = (parsed.pathname === "/" || parsed.pathname === "") && domain === siteDomain(domain);
    const titleMatches = isFrontPage && nameKey(hit.title ?? "").includes(brandKey);
    if (domainMatches || titleMatches) return { domain, url: `https://${domain}` };
  }
  return null;
}

/**
 * The obvious addresses to try first for a brand, before spending a search on it:
 * "KittySpout" → kittyspout.com, kittyspout.co. Only for names long enough to be distinctive.
 */
export function guessDomains(brand: string): string[] {
  const key = nameKey(brand);
  return key.length >= 5 ? [`${key}.com`, `${key}.co`] : [];
}

/** Does this home page belong to the brand? Its title or its declared site name must contain the name. */
export function homepageNamesBrand(brand: string, html: string): boolean {
  const key = nameKey(brand);
  if (key.length < 3) return false;
  return [extractTitle(html) ?? "", extractSiteName(html) ?? ""].some((text) => nameKey(text).includes(key));
}

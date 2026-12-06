import "server-only";
import { guessDomains, homepageNamesBrand, pickOfficialSite } from "./domain";
import { fetchDirect } from "./fetch-page";
import { tavilySearch } from "./tavily";

/** The searches tried, in order, until one shows the brand's own website. */
export function websiteSearches(brandName: string): string[] {
  return [`${brandName} official website`, `${brandName} official site shop`];
}

/**
 * Finds a brand's official website.
 * 1. Free: try the obvious address (brandname.com, brandname.co). Code accepts it only if the
 *    home page's title or site name contains the brand's name.
 * 2. Otherwise a web search (1 Tavily credit, cached). Code picks the result (pickOfficialSite):
 *    never a marketplace, social network or news site, and the domain or front-page title must
 *    contain the brand's name.
 * 3. If that finds nothing, ONE more search worded differently: "official website" often returns
 *    only marketplaces and articles for a small brand, while "official site shop" finds its store.
 *    It costs 1 more credit, only for brands the first search missed.
 */
export async function findOfficialWebsite(brandName: string): Promise<{ domain: string; url: string } | null> {
  for (const domain of guessDomains(brandName)) {
    const page = await fetchDirect(`https://${domain}/`);
    if (page.ok && /html/i.test(page.contentType) && homepageNamesBrand(brandName, page.body)) {
      return { domain, url: `https://${domain}` };
    }
  }
  for (const query of websiteSearches(brandName)) {
    const site = pickOfficialSite(brandName, await tavilySearch({ query, maxResults: 5 }));
    if (site) return site;
  }
  return null;
}

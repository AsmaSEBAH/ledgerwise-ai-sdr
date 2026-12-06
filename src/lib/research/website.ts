import "server-only";
import { guessDomains, homepageNamesBrand, pickOfficialSite } from "./domain";
import { fetchDirect } from "./fetch-page";
import { tavilySearch } from "./tavily";

/**
 * Finds a brand's official website.
 * 1. Free: try the obvious address (brandname.com, brandname.co). Code accepts it only if the
 *    home page's title or site name contains the brand's name.
 * 2. Otherwise one web search (1 Tavily credit, cached). Code picks the result (pickOfficialSite):
 *    never a marketplace, social network or news site, and the domain or front-page title must
 *    contain the brand's name.
 */
export async function findOfficialWebsite(brandName: string): Promise<{ domain: string; url: string } | null> {
  for (const domain of guessDomains(brandName)) {
    const page = await fetchDirect(`https://${domain}/`);
    if (page.ok && /html/i.test(page.contentType) && homepageNamesBrand(brandName, page.body)) {
      return { domain, url: `https://${domain}` };
    }
  }
  const hits = await tavilySearch({ query: `${brandName} official website`, maxResults: 5 });
  return pickOfficialSite(brandName, hits);
}

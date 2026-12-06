// Every discovery search the agent runs, in one place, so they are easy to read and to tune.
// Three groups, one per "why now" signal in Ledgerwise's ideal customer profile.
// Each search costs 1 Tavily credit the first time (20 results, "basic" depth) and nothing after
// that (answers are cached).
//
// Second version (Phase 2c). The first 18 searches found only 10 new brands: generic searches
// return big companies, and funding searches limited to news sites returned 1 to 3 results.
// These lean on sources full of small US product brands with named founders: Shark Tank recaps,
// funding round-ups, "now at Target / on Amazon" announcements and Faire wholesale launches.
//
// Third version (Phase 2d). Shark Tank recaps gave by far the best yield (36 brands from 2 searches);
// hiring searches gave almost nothing. So: more searches of the Shark Tank kind (recaps, updates,
// "as seen on Shark Tank" brands now at Amazon or Target), small founder-led US brands in local
// business news, and Kickstarter / Indiegogo products that became online stores. The hiring
// searches run LAST. Only searches whose id is new run: the earlier ones are already done.

export type SignalType = "hiring" | "funding" | "new_channel";

export type DiscoveryQuery = {
  /** Stable name: it is how the run remembers which searches are already done. */
  id: string;
  signal: SignalType;
  query: string;
  topic: "general" | "news";
  timeRange?: "week" | "month" | "year";
  /** Only results published after this date (YYYY-MM-DD). */
  startDate?: string;
  includeDomains?: string[];
  /**
   * A search for round-up articles (several brands, each with its own entry). The model reads
   * the full text and lists every brand with its own entry, not only the one the article is about.
   */
  roundup?: boolean;
};

const JOB_BOARDS = ["jobs.lever.co", "boards.greenhouse.io", "jobs.ashbyhq.com", "apply.workable.com", "wellfound.com"];

// "The last 3 years" for Shark Tank. A fixed date, not "today minus 3 years": the date is part of
// the cache key, and a key that changes every day would pay for the same search again.
const SHARK_TANK_SINCE = "2023-12-01";

const hiring = (id: string, query: string): DiscoveryQuery => ({
  id: `hiring-${id}`,
  signal: "hiring",
  query,
  topic: "general",
  includeDomains: JOB_BOARDS,
});

/** Funding news from the last year, optionally from a few sites only. */
const funding = (id: string, query: string, sites?: string[], roundup = false): DiscoveryQuery => ({
  id: `funding-${id}`,
  signal: "funding",
  query,
  // "general": with "news", a search limited to a few sites returned only 1 to 3 results.
  topic: "general",
  timeRange: "year",
  ...(sites ? { includeDomains: sites } : {}),
  ...(roundup ? { roundup } : {}),
});

/** Shark Tank recaps: many small US product brands, each with its founders named. */
const sharkTank = (id: string, query: string, sites?: string[]): DiscoveryQuery => ({
  id: `funding-sharktank-${id}`,
  signal: "funding",
  query,
  topic: "general",
  startDate: SHARK_TANK_SINCE,
  ...(sites ? { includeDomains: sites } : {}),
  roundup: true,
});

/** Brands that were on Shark Tank and now sell at Amazon, Target or Walmart: a new channel, from a list article. */
const sharkTankChannel = (id: string, query: string): DiscoveryQuery => ({
  id: `channel-sharktank-${id}`,
  signal: "new_channel",
  query,
  topic: "general",
  startDate: SHARK_TANK_SINCE,
  roundup: true,
});

const newChannel = (id: string, query: string, roundup = false): DiscoveryQuery => ({
  id: `channel-${id}`,
  signal: "new_channel",
  query,
  topic: "general",
  timeRange: "year",
  ...(roundup ? { roundup } : {}),
});

export const HIRING_QUERIES: DiscoveryQuery[] = [
  hiring("v2-staff-accountant", "Staff Accountant consumer products brand Shopify"),
  hiring("v2-bookkeeper", "Bookkeeper direct-to-consumer brand"),
  hiring("v2-accounting-manager-cpg", "Accounting Manager CPG brand ecommerce"),
  hiring("v2-controller", "Controller DTC brand Shopify Amazon"),
  hiring("v2-finance-manager", "Finance Manager consumer brand ecommerce"),
  hiring("v2-fpa", "FP&A Manager consumer goods brand"),
  hiring("v2-head-of-finance", "Head of Finance consumer brand startup"),
  hiring("v2-ops-manager-shopify", "Operations Manager Shopify brand"),
  hiring("v2-ops-associate", "Operations Associate DTC brand inventory"),
  hiring("v2-ops-beverage", "Operations Manager beverage brand"),
  hiring("v2-finance-ops-beauty", "Finance and Operations skincare beauty brand"),
  hiring("v2-ops-apparel", "Operations Manager apparel brand direct-to-consumer"),
  hiring("v2-accountant-food", "Accountant food brand startup"),
];

export const FUNDING_QUERIES: DiscoveryQuery[] = [
  sharkTank("s17", "Shark Tank season 17 products recap every pitch"),
  sharkTank("s16", "Shark Tank season 16 products recap every pitch"),
  sharkTank("s15", "Shark Tank season 15 products deals recap"),
  sharkTank("deals-2026", "Shark Tank 2026 episode recap products founders deal"),
  sharkTank("deals-2025", "Shark Tank 2025 episode recap products founders deal"),
  // Phase 2d: more recaps and "where are they now" updates
  sharkTank("s18", "Shark Tank season 18 products recap every pitch"),
  sharkTank("blog-s17", "Shark Tank season 17 episode recap products founders deals", ["sharktankblog.com"]),
  sharkTank("blog-s16", "Shark Tank season 16 episode recap products founders deals", ["sharktankblog.com"]),
  sharkTank("blog-s18", "Shark Tank season 18 episode recap products founders deals", ["sharktankblog.com"]),
  sharkTank("update-2026", "Shark Tank update 2026 where are they now sales after the show"),
  sharkTank("update-2025", "Shark Tank updates 2025 company update sales since the show"),
  sharkTank("deals-this-season", "Shark Tank who got a deal this season small product brands"),
  funding("finsmes-consumer-seed", "consumer brand raises seed funding", ["finsmes.com"]),
  funding("finsmes-dtc", "direct-to-consumer brand raises funding", ["finsmes.com"]),
  funding("finsmes-food-bev", "food beverage brand raises seed round", ["finsmes.com"]),
  funding("modernretail-raises", "brand raises seed round", ["modernretail.co"]),
  funding("modernretail-funding", "DTC brand funding round founder", ["modernretail.co"]),
  funding("roundup-cpg", "CPG funding roundup brands raised this week", undefined, true),
  funding("founder-pre-seed", "founder-led DTC brand raises pre-seed round"),
  funding("founder-seed", "founder-led consumer brand closes seed round to grow ecommerce"),
  funding("female-founder-seed", "female founder consumer products brand raises seed funding"),
  // Phase 2d: crowdfunded products that grew into online stores
  funding("kickstarter-store", "Kickstarter funded product now sells on its own online store founder"),
  funding("indiegogo-store", "Indiegogo campaign product now available on Shopify store founder story"),
  funding("crowdfunded-roundup", "crowdfunded products that became successful online brands", undefined, true),
];

export const NEW_CHANNEL_QUERIES: DiscoveryQuery[] = [
  newChannel("now-on-amazon", "small brand now available on Amazon founder announces"),
  newChannel("launches-amazon", "founder-led brand launches on Amazon"),
  newChannel("now-at-target", "brand now available at Target stores founder"),
  newChannel("now-at-whole-foods", "brand now available at Whole Foods founder"),
  newChannel("now-at-costco", "small brand now available at Costco founder"),
  newChannel("now-at-walmart", "small brand launches in Walmart stores founder"),
  newChannel("now-at-sprouts", "brand launches at Sprouts Farmers Market nationwide"),
  newChannel("faire-launch", "brand launches wholesale on Faire independent retailers"),
  newChannel("faire-wholesale", "DTC brand expands into wholesale with Faire"),
  newChannel("wholesale-expansion", "direct-to-consumer brand expands into wholesale retail partners"),
  newChannel("new-at-target-roundup", "new brands at Target this month", true),
  newChannel("new-at-whole-foods-roundup", "new products brands Whole Foods this month", true),
  newChannel("international", "US DTC brand expands to Canada and UK"),
  // Phase 2d: "as seen on Shark Tank" brands now at Amazon, Target or Walmart
  sharkTankChannel("amazon", "as seen on Shark Tank brands now available on Amazon"),
  sharkTankChannel("target", "Shark Tank products now in Target stores"),
  sharkTankChannel("walmart", "Shark Tank brand now available at Walmart"),
  // Phase 2d: small founder-led US brands in local business news
  newChannel("local-stores-online", "local founder small business product now sold in stores and online"),
  newChannel("local-launch", "small business owner launches product line online store local news"),
  newChannel("local-amazon", "local entrepreneur product now on Amazon and Shopify"),
];

/**
 * All searches. Funding and new-channel searches alternate, so that even a short run finds a mix; the
 * hiring searches come LAST, because they found almost nothing (a run stops as soon as enough
 * brands are waiting, so the last searches may never run).
 */
export const DISCOVERY_QUERIES: DiscoveryQuery[] = (() => {
  const groups = [FUNDING_QUERIES, NEW_CHANNEL_QUERIES];
  const longest = Math.max(...groups.map((group) => group.length));
  const ordered: DiscoveryQuery[] = [];
  for (let i = 0; i < longest; i++) for (const group of groups) if (group[i]) ordered.push(group[i]);
  return [...ordered, ...HIRING_QUERIES];
})();

// Every discovery search the agent runs, in one place, so they are easy to read and to tune.
// Three groups, one per "why now" signal in Ledgerwise's ideal customer profile.
// Each search costs 1 Tavily credit the first time and nothing after that (answers are cached).

export type SignalType = "hiring" | "funding" | "new_channel";

export type DiscoveryQuery = {
  /** Stable name: it is how the run remembers which searches are already done. */
  id: string;
  signal: SignalType;
  query: string;
  topic: "general" | "news";
  timeRange?: "week" | "month" | "year";
  includeDomains?: string[];
};

const JOB_BOARDS = ["jobs.lever.co", "boards.greenhouse.io", "jobs.ashbyhq.com", "apply.workable.com", "wellfound.com"];
const FUNDING_NEWS = ["finsmes.com", "techcrunch.com", "modernretail.co", "businesswire.com", "prnewswire.com"];

const hiring = (id: string, query: string): DiscoveryQuery => ({
  id: `hiring-${id}`,
  signal: "hiring",
  query,
  topic: "general",
  includeDomains: JOB_BOARDS,
});

const funding = (id: string, query: string, newsSitesOnly: boolean): DiscoveryQuery => ({
  id: `funding-${id}`,
  signal: "funding",
  query,
  topic: "news",
  timeRange: "year",
  ...(newsSitesOnly ? { includeDomains: FUNDING_NEWS } : {}),
});

const newChannel = (id: string, query: string): DiscoveryQuery => ({
  id: `channel-${id}`,
  signal: "new_channel",
  query,
  topic: "news",
  timeRange: "year",
});

export const HIRING_QUERIES: DiscoveryQuery[] = [
  hiring("finance-manager", "Finance Manager at a Shopify DTC consumer brand"),
  hiring("accounting-manager", "Accounting Manager at an ecommerce consumer products brand"),
  hiring("bookkeeper", "Bookkeeper for a direct-to-consumer ecommerce brand"),
  hiring("controller", "Controller at a DTC consumer brand selling on Shopify and Amazon"),
  hiring("head-of-finance", "Head of Finance at a fast-growing ecommerce brand"),
  hiring("operations-manager", "Operations Manager at a Shopify consumer brand"),
  hiring("ops-finance-associate", "Finance and Operations Associate at a DTC brand"),
];

export const FUNDING_QUERIES: DiscoveryQuery[] = [
  funding("dtc-seed", "DTC brand raises seed round", true),
  funding("ecommerce-series-a", "ecommerce consumer brand raises Series A", true),
  funding("shopify-brand", "Shopify brand raises funding to grow", true),
  funding("consumer-startup", "direct-to-consumer startup closes funding round", true),
  funding("cpg-seed", "consumer packaged goods brand seed funding online sales", false),
  funding("brand-investment", "online consumer brand secures investment to expand", false),
];

export const NEW_CHANNEL_QUERIES: DiscoveryQuery[] = [
  newChannel("retail-launch", "DTC brand launches in retail stores nationwide"),
  newChannel("wholesale", "direct-to-consumer brand expands into wholesale"),
  newChannel("amazon-launch", "Shopify brand launches on Amazon"),
  newChannel("international", "US DTC brand expands to new countries international launch"),
  newChannel("big-box", "ecommerce brand launches at Target Walmart Whole Foods"),
];

/** All searches, alternating between the three signals so that even a short run finds a mix. */
export const DISCOVERY_QUERIES: DiscoveryQuery[] = (() => {
  const groups = [HIRING_QUERIES, FUNDING_QUERIES, NEW_CHANNEL_QUERIES];
  const longest = Math.max(...groups.map((group) => group.length));
  const ordered: DiscoveryQuery[] = [];
  for (let i = 0; i < longest; i++) for (const group of groups) if (group[i]) ordered.push(group[i]);
  return ordered;
})();

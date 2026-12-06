import "server-only";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { generateStructured } from "@/lib/ai/generate";
import { untrustedBlock } from "@/lib/ai/untrusted";
import { getDb } from "@/lib/db";
import { candidates, companies, events } from "@/lib/db/schema";
import { isBlockedDomain, nameKey, normalizeDomain, websiteShownIn } from "./domain";
import { DISCOVERY_QUERIES, type DiscoveryQuery } from "./queries";
import { isTavilyFatal, tavilySearch, type TavilyHit } from "./tavily";

// Discovery: search the web for brands that show a "why now" signal, let the model read the
// results and name the brands, then let code check and deduplicate them.
// Found brands go to the `candidates` table; research happens later, one candidate at a time.

const SEARCH_DONE = "discovery.search_done"; // events.action: lets a rerun skip searches already read

// Which version of the rules above a search was read with. The first 15 searches were read with the
// old rules (they listed brands that were only mentioned in an article, and the wrong job posts).
// Searches done with an older version run again: the Tavily answers are cached, so it costs no credits.
const RULES_VERSION = 2;

const brandsSchema = z.object({
  brands: z.array(
    z.object({
      name: z.string().describe("The brand's name, written as in the search result"),
      website: z
        .string()
        .nullable()
        .describe("The brand's own website if the result text shows it, otherwise null. Never guess."),
      result: z.number().int().describe("Number of the search result that mentions the brand (R1 is 1)"),
    }),
  ),
});

const INSTRUCTIONS = `You help a US bookkeeping firm find prospects: US e-commerce brands that sell their own products online (Shopify, Amazon or their own website), with roughly $1M to $10M in yearly revenue or 5 to 50 employees.

Read the numbered search results and list the brands that could fit.
- Only the company a result is ABOUT (see the rule for this search below). Never a brand that is only mentioned in passing: a customer, partner, retailer, example, or an investor's other company.
- Include a brand only if the result shows it is a brand selling its own consumer products.
- Skip retailers and marketplaces that sell other companies' products; agencies, consultancies and service firms; software, app and SaaS companies; famous large brands (household names, public companies, more than about 200 employees); companies clearly based outside the United States; investors, publishers and job boards.
- Write the brand name exactly as the result writes it.
- website: only when the result text shows the brand's own website address. Otherwise null. Never guess a website.
- If no brand fits, return an empty list.`;

// Learned from the first real run: a funding article about one startup produced the brands it
// merely mentioned, and hiring searches returned e-commerce jobs. The signal must be the brand's own.
const SIGNAL_RULES: Record<DiscoveryQuery["signal"], string> = {
  hiring:
    "Rule for this search (job posts): list the EMPLOYER, and only when the job is in finance, accounting, bookkeeping or operations (for example controller, accountant, bookkeeper, finance manager, head of finance, operations manager). Skip job posts for other roles (marketing, e-commerce, design, sales, engineering) and posts by recruiting agencies that do not name the employer.",
  funding:
    "Rule for this search (funding news): list only a brand that ITSELF raised money, named as the company raising the round.",
  new_channel:
    "Rule for this search (new sales channels): list only a brand that ITSELF is launching in a new channel: retail stores, wholesale, Amazon, or new countries.",
};

function instructionsFor(signal: DiscoveryQuery["signal"]): string {
  return `${INSTRUCTIONS}\n\n${SIGNAL_RULES[signal]}`;
}

function parseDate(text: string | null): Date | null {
  if (!text) return null;
  const date = new Date(text);
  return Number.isNaN(date.getTime()) ? null : date;
}

function promptFor(hits: TavilyHit[]): string {
  const blocks = hits.map((hit, index) =>
    untrustedBlock(
      { id: `R${index + 1}`, url: hit.url, ...(hit.publishedDate ? { published: hit.publishedDate } : {}) },
      `${hit.title}\n${hit.content}`,
    ),
  );
  return `Search results:\n\n${blocks.join("\n\n")}`;
}

/** Names and domains we already know, so the same brand is never added twice. */
async function knownBrands(): Promise<{ keys: Set<string>; domains: Set<string> }> {
  const db = getDb();
  const [candidateRows, companyRows] = await Promise.all([
    db.select({ key: candidates.nameKey, domain: candidates.domain }).from(candidates),
    db.select({ name: companies.name, domain: companies.domain }).from(companies),
  ]);
  return {
    keys: new Set([...candidateRows.map((row) => row.key), ...companyRows.map((row) => nameKey(row.name))]),
    domains: new Set([...candidateRows.map((row) => row.domain), ...companyRows.map((row) => row.domain)].filter((d): d is string => !!d)),
  };
}

/** Runs one search and saves the new brands it finds. Returns how many were added. */
async function discoverFromQuery(query: DiscoveryQuery): Promise<number> {
  const hits = await tavilySearch({
    query: query.query,
    topic: query.topic,
    timeRange: query.timeRange,
    includeDomains: query.includeDomains,
    maxResults: 10,
  });

  let added = 0;
  if (hits.length > 0) {
    const answer = await generateStructured({
      purpose: "discover_brands",
      schema: brandsSchema,
      instructions: instructionsFor(query.signal),
      prompt: promptFor(hits),
    });

    const known = await knownBrands();
    for (const brand of answer.brands) {
      const name = brand.name.trim();
      const key = nameKey(name);
      const hit = hits[brand.result - 1];
      // Code checks what the model proposed: a real result, a usable name, a new brand.
      if (!hit || name.length > 80 || key.length < 3 || known.keys.has(key)) continue;
      let domain = brand.website ? normalizeDomain(brand.website) : null;
      if (domain && isBlockedDomain(domain)) domain = null; // a marketplace or job board is not their site
      // The model may only copy a website shown in the result (a run produced a misspelled one).
      if (domain && !websiteShownIn(domain, `${hit.url} ${hit.title} ${hit.content}`)) domain = null;
      if (domain && known.domains.has(domain)) continue;

      const inserted = await getDb()
        .insert(candidates)
        .values({
          name,
          nameKey: key,
          domain,
          signal: query.signal,
          sourceUrl: hit.url,
          sourceTitle: hit.title || null,
          sourcePublishedAt: parseDate(hit.publishedDate),
        })
        .onConflictDoNothing()
        .returning({ id: candidates.id });
      if (inserted.length > 0) {
        added += 1;
        known.keys.add(key);
        if (domain) known.domains.add(domain);
      }
    }
  }

  await getDb()
    .insert(events)
    .values({
      actor: "agent",
      action: SEARCH_DONE,
      reason: `Searched the web for "${query.query}" and found ${added} new brand${added === 1 ? "" : "s"}.`,
      data: { queryId: query.id, results: hits.length, added, rulesVersion: RULES_VERSION },
    });
  return added;
}

async function doneQueryIds(): Promise<Set<string>> {
  const rows = await getDb()
    .select({
      queryId: sql<string>`${events.data}->>'queryId'`,
      // Events written before the version existed have none: they count as version 1.
      rulesVersion: sql<number>`coalesce((${events.data}->>'rulesVersion')::int, 1)`,
    })
    .from(events)
    .where(eq(events.action, SEARCH_DONE));
  return new Set(rows.filter((row) => row.rulesVersion >= RULES_VERSION).map((row) => row.queryId));
}

export async function countNewCandidates(): Promise<number> {
  const [row] = await getDb()
    .select({ count: sql<number>`count(*)::int` })
    .from(candidates)
    .where(eq(candidates.status, "new"));
  return row?.count ?? 0;
}

/**
 * Runs searches that were not run before, until at least `wanted` brands are waiting to be
 * researched (or no searches are left). `log` prints progress.
 */
export async function runDiscovery(wanted: number, log: (line: string) => void): Promise<{ searches: number; added: number }> {
  let waiting = await countNewCandidates();
  const done = await doneQueryIds();
  let searches = 0;
  let added = 0;

  for (const query of DISCOVERY_QUERIES) {
    if (waiting >= wanted) break;
    if (done.has(query.id)) continue;
    try {
      const found = await discoverFromQuery(query);
      searches += 1;
      added += found;
      waiting += found;
      log(`  search "${query.query}" → ${found} new brand${found === 1 ? "" : "s"}`);
    } catch (error) {
      // One failing search must not stop discovery. It is not marked done, so it runs next time.
      log(`  search "${query.query}" failed: ${error instanceof Error ? error.message.slice(0, 160) : error}`);
      if (isTavilyFatal(error)) throw error; // bad key or no credits left: every next search would fail too
    }
  }
  return { searches, added };
}

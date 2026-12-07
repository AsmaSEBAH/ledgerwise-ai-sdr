// Research + qualification, from the command line.
//
//   npm run research -- --limit 10      research up to 10 companies (default 10)
//   npm run research -- --force         research companies again, even finished ones
//   npm run research -- --discover      run every discovery search not run yet
//   npm run research -- --recheck-only  only check the companies researched earlier (steps 1 and 2 below)
//   npm run research -- --force --only deviledeggco.com
//                                       research ONE company again (by its website), nothing else:
//                                       no checks of other companies, no discovery, no new brands
//
// Order: (0) leads that are Not a fit get their open drafts cancelled and conversations closed,
// (1) the size check for finished companies that do not have one yet (they are qualified again from
// the pages already saved), (2) the same-business check of their facts from other websites,
// (3) discovery, (4) research.
//
// Resumable: finished companies are skipped (unless --force), companies that failed or were left
// halfway by a stopped run are picked up first, and every Tavily answer is cached so a rerun costs
// no credits for what it already fetched. One failing company never stops the run. When every free
// AI model has used up its quota for the day, the run stops cleanly and says when to resume.
// Runs with `--conditions=react-server` (see package.json) so it can use the app's server code.
import "./load-env";
import { count, eq, gte, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { candidates, companies, llmCalls, qualifications } from "@/lib/db/schema";
import { TIER_LABELS } from "@/lib/qualify/rubric";
import { isDailyQuotaUsedUp } from "@/lib/ai/run-chain";
import { withdrawFromAllNotAFit } from "@/lib/email/withdraw";
import { companiesWithNamedContact } from "@/lib/leads/contacts";
import { readyForOutreach } from "@/lib/leads/definitions";
import { isQualified } from "@/lib/qualify/score";
import { runDiscovery } from "@/lib/research/discover";
import { normalizeDomain } from "@/lib/research/domain";
import {
  companiesToRedo,
  companiesWithoutSameBusinessCheck,
  companiesWithoutSizeCheck,
  newCandidatesInTurn,
  recheckSameBusiness,
  recheckSize,
  researchAgain,
  researchCandidate,
  type CompanyReport,
  type RecheckReport,
  type SameBusinessReport,
} from "@/lib/research/pipeline";
import { tavilyStats } from "@/lib/research/tavily";

// Gemini's free daily quotas reset at midnight Pacific time, which is 09:00 in Algiers (UTC+1).
const QUOTA_STOP_MESSAGE =
  "Every free AI model has used up its quota for today, so the run stopped here.\n" +
  "  Run `npm run research` again tomorrow after 09:00 (Algiers time), when the free quotas reset.\n" +
  "  Finished companies are not redone; the company that was cut off is picked up first.";

type Options = { limit: number; force: boolean; discover: boolean; recheckOnly: boolean; only: string | null };

function parseArgs(argv: string[]): Options {
  const options: Options = { limit: 10, force: false, discover: false, recheckOnly: false, only: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--force") options.force = true;
    else if (arg === "--discover") options.discover = true;
    else if (arg === "--recheck-only") options.recheckOnly = true;
    else if (arg === "--only") {
      const domain = normalizeDomain(argv[++i] ?? "");
      if (!domain) throw new Error("--only needs a website, e.g. --only deviledeggco.com");
      options.only = domain;
    }    else if (arg === "--limit") {
      const value = Number(argv[++i]);
      if (!Number.isInteger(value) || value < 1) throw new Error("--limit needs a whole number, e.g. --limit 10");
      options.limit = value;
    } else throw new Error(`Unknown option "${arg}". Use --limit N, --force, --discover, --recheck-only or --only <website>.`);
  }
  // A finished company is only redone with --force, so --only without it would do nothing.
  if (options.only && !options.force) throw new Error("--only researches a finished company again: add --force.");
  return options;
}

const log = (line: string) => console.log(line);

const SIZE_LABELS = { yes: "fits", no: "TOO BIG OR TOO SMALL", unknown: "unknown" } as const;

function describe(report: CompanyReport): string {
  if (report.status === "skipped") return `skipped: ${report.note}`;
  if (report.status === "failed") return `FAILED: ${report.note}`;
  const flag = report.needsReview ? " · check a gate" : "";
  const size = report.size ? ` · size ${SIZE_LABELS[report.size.verdict]}` : "";
  return `${TIER_LABELS[report.tier!]} ${report.score}/100${flag}${size} · ${report.verified} verified, ${report.rejected} rejected`;
}

function tierText(value: { tier: keyof typeof TIER_LABELS; score: number } | null): string {
  return value ? `${TIER_LABELS[value.tier]} ${value.score}` : "-";
}

function table(rows: string[][]): string {
  const widths = rows[0].map((_, column) => Math.max(...rows.map((row) => row[column].length)));
  return rows.map((row) => row.map((cell, column) => cell.padEnd(widths[column])).join("  ")).join("\n");
}

async function llmUsageSince(startedAt: Date) {
  const rows = await getDb()
    .select({
      model: llmCalls.model,
      calls: count(),
      failed: sql<number>`count(*) filter (where not ${llmCalls.ok})::int`,
      inputTokens: sql<number>`coalesce(sum(${llmCalls.inputTokens}), 0)::int`,
      outputTokens: sql<number>`coalesce(sum(${llmCalls.outputTokens}), 0)::int`,
      cost: sql<number>`coalesce(sum(${llmCalls.estimatedCostUsd}), 0)::float`,
    })
    .from(llmCalls)
    .where(gte(llmCalls.createdAt, startedAt))
    .groupBy(llmCalls.model);
  return rows;
}

async function allTimeCounts() {
  const db = getDb();
  const [candidateCount] = await db.select({ n: count() }).from(candidates);
  const [companyCount] = await db.select({ n: count() }).from(companies).where(eq(companies.researchStatus, "done"));
  const tiers = await db.select({ companyId: qualifications.companyId, tier: qualifications.tier, needsReview: qualifications.needsReview }).from(qualifications);
  const withContact = await companiesWithNamedContact();
  return {
    candidates: candidateCount.n,
    researched: companyCount.n,
    // Fits the profile = Strong, Good or Weak fit (a failed gate is always Not a fit).
    fits: tiers.filter((row) => row.tier !== "not_a_fit").length,
    // Ready for outreach = Strong or Good fit AND a named contact: only these get a first email.
    ready: tiers.filter((row) => readyForOutreach(row.tier, withContact.has(row.companyId))).length,
    needsReview: tiers.filter((row) => row.tier !== "not_a_fit" && row.needsReview).length,
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  // The database clock decides which llm_calls rows belong to this run (no clock-skew surprises).
  const result = await getDb().execute<{ now: string }>(sql`select now() as now`);
  const startedAt = new Date(result.rows[0].now);

  console.log(`Research run: ${options.only ? `only ${options.only}` : `up to ${options.limit} companies`}${options.force ? ", --force" : ""}${options.discover ? ", --discover" : ""}\n`);

  const rechecks: RecheckReport[] = [];
  const sameBusiness: SameBusinessReport[] = [];
  let withdrawn: Awaited<ReturnType<typeof withdrawFromAllNotAFit>> = [];
  const reports: CompanyReport[] = [];
  let discovery = { searches: 0, added: 0 };
  let quotaStop = false;
  let researched = 0;
  let modelFailuresInARow = 0;
  const done = () => researched >= options.limit;

  const handle = async (label: string, work: () => Promise<CompanyReport>) => {
    log(`  ${label}`);
    const report = await work();
    reports.push(report);
    if (report.status !== "skipped") researched += 1;
    log(`    → ${describe(report)}`);
    // If the models keep failing (quota used up), stop instead of failing every company.
    modelFailuresInARow = report.status === "failed" && /AI models could not answer/.test(report.note ?? "") ? modelFailuresInARow + 1 : 0;
    if (modelFailuresInARow >= 2) {
      throw new Error("the AI models failed for two companies in a row (a used-up free quota?). The next run retries the failed companies.");
    }
  };

  try {
    // 0. A lead that is Not a fit gets nothing more: cancel its waiting drafts, close its open conversations.
    withdrawn = await withdrawFromAllNotAFit();
    for (const item of withdrawn) log(`  Not a fit: company ${item.company}: ${item.outcome.cancelledEmails} draft(s) cancelled, ${item.outcome.closedThreads} conversation(s) closed`);

    // 1. Size check for companies researched before it existed: the size search and the saved
    //    pages, then a new qualification. Not counted in --limit: nothing is researched again.
    //    Skipped with --only, which touches one company and nothing else.
    const unchecked = options.only ? [] : await companiesWithoutSizeCheck();
    if (unchecked.length > 0) {
      console.log(`Size check of ${unchecked.length} compan${unchecked.length === 1 ? "y" : "ies"} researched before it existed (or checked with an older version)`);
      for (const company of unchecked) {
        log(`  ${company.name} (${company.domain})`);
        try {
          const report = await recheckSize(company, log);
          rechecks.push(report);
          log(`    → ${tierText(report.before)} → ${tierText(report.after)} · size ${report.size ? SIZE_LABELS[report.size.verdict] : "?"}`);
        } catch (error) {
          if (isDailyQuotaUsedUp(error)) throw error;
          // Not marked as checked, so the next run tries again. The old qualification stays.
          log(`    size check failed (tried again next run): ${error instanceof Error ? error.message.slice(0, 200) : error}`);
        }
      }
      console.log("");
    }

    // 1b. Same-business check of the facts already saved from other websites (no page is fetched).
    const unchecked2 = options.only ? [] : await companiesWithoutSameBusinessCheck();
    if (unchecked2.length > 0) {
      console.log(`Same-business check of ${unchecked2.length} compan${unchecked2.length === 1 ? "y" : "ies"} (facts from other websites)`);
      for (const company of unchecked2) {
        log(`  ${company.name} (${company.domain})`);
        try {
          const report = await recheckSameBusiness(company, log);
          sameBusiness.push(report);
          log(`    → ${report.checked} checked, ${report.rejected} rejected · ${tierText(report.before)} → ${tierText(report.after)}`);
        } catch (error) {
          if (isDailyQuotaUsedUp(error)) throw error;
          // Not marked as checked, so the next run tries again.
          log(`    same-business check failed (tried again next run): ${error instanceof Error ? error.message.slice(0, 200) : error}`);
        }
      }
      console.log("");
    }
    if (options.recheckOnly) {
      console.log("--recheck-only: no discovery and no new research.");
    } else if (options.only) {
      const [company] = (await companiesToRedo(true)).filter((item) => item.domain === options.only);
      if (!company) throw new Error(`No company has the website ${options.only}.`);
      console.log("Research");
      await handle(`${company.name} (${company.domain}) — again`, () => researchAgain(company, log));
    } else {
      // 2. Discovery: make sure enough brands are waiting (about 3 per company wanted, because some
      //    are skipped: no website found, already known, not a brand's own site).
      console.log("Discovery");
      discovery = await runDiscovery(options.discover ? Number.POSITIVE_INFINITY : options.limit * 3, log);
      console.log(`  ${discovery.searches} new search${discovery.searches === 1 ? "" : "es"}, ${discovery.added} new brand${discovery.added === 1 ? "" : "s"}\n`);

      // 3. Research, one company at a time.
      console.log("Research");
      for (const company of await companiesToRedo(options.force)) {
        if (done()) break;
        await handle(`[${researched + 1}/${options.limit}] ${company.name} (${company.domain}) — again`, () => researchAgain(company, log));
      }
      const queue = await newCandidatesInTurn();
      for (const candidate of queue) {
        if (done()) break;
        await handle(`[${researched + 1}/${options.limit}] ${candidate.name} (found by ${candidate.signal.replace("_", " ")} search)`, () =>
          researchCandidate(candidate, log),
        );
      }
    }
  } catch (error) {
    // Only errors that would hit every next company end up here (no Tavily credits, no AI model).
    if (isDailyQuotaUsedUp(error)) {
      // Expected on free tiers, and nothing is lost: a clean stop, not a failure.
      quotaStop = true;
      console.log(`\nSTOPPED: ${QUOTA_STOP_MESSAGE}`);
    } else {
      console.error(`\nStopped early: ${error instanceof Error ? error.message : error}`);
      process.exitCode = 1;
    }
  }

  // 3. Summary
  const finished = reports.filter((report) => report.status === "done");
  const usage = await llmUsageSince(startedAt);
  const totals = await allTimeCounts();
  const sum = (pick: (row: (typeof usage)[number]) => number) => usage.reduce((total, row) => total + pick(row), 0);

  console.log("\nSummary (this run)");
  if (rechecks.length > 0) {
    const dropped = rechecks.filter((r) => r.before && isQualified(r.before.tier) && !isQualified(r.after.tier));
    console.log(
      `  Size check of earlier companies: ${rechecks.length} re-qualified, ` +
        `${rechecks.filter((r) => r.size?.verdict === "no").length} too big or too small, ${dropped.length} no longer qualified`,
    );
  }
  if (withdrawn.length > 0) {
    console.log(
      `  Not a fit, outreach withdrawn: ${withdrawn.reduce((n, r) => n + r.outcome.cancelledEmails, 0)} draft(s) cancelled, ` +
        `${withdrawn.reduce((n, r) => n + r.outcome.closedThreads, 0)} conversation(s) closed`,
    );
  }
  if (sameBusiness.length > 0) {
    console.log(
      `  Same-business check of earlier companies: ${sameBusiness.length} companies, ${sameBusiness.reduce((n, r) => n + r.checked, 0)} facts from other websites checked, ` +
        `${sameBusiness.reduce((n, r) => n + r.rejected, 0)} rejected`,
    );
  }
  console.log(`  Brands found: ${discovery.added} new (${totals.candidates} in total)`);
  console.log(
    `  Companies researched: ${finished.length} done, ${reports.filter((r) => r.status === "failed").length} failed, ` +
      `${reports.filter((r) => r.status === "skipped").length} skipped`,
  );
  console.log(
    `  Fit the profile (Strong, Good or Weak, no failed gate): ${finished.filter((r) => r.tier !== "not_a_fit").length}` +
      ` · Strong or Good fit: ${finished.filter((r) => isQualified(r.tier!)).length} (ready for outreach only with a named contact: see "All time")` +
      ` · with a gate to check: ${finished.filter((r) => r.tier !== "not_a_fit" && r.needsReview).length}`,
  );
  console.log(`  Quotes: ${sum0(finished, "verified")} verified, ${sum0(finished, "rejected")} rejected (never shown)`);
  console.log(
    `  Tavily: about ${tavilyStats.credits.toFixed(1)} credits used (${tavilyStats.searches} searches, ` +
      `${tavilyStats.extracts} extract calls, ${tavilyStats.cacheHits} answers from the cache)`,
  );
  console.log(
    `  AI calls: ${sum((row) => row.calls)} (${sum((row) => row.failed)} failed) · tokens: ${sum((row) => row.inputTokens)} in, ` +
      `${sum((row) => row.outputTokens)} out · estimated cost: $${sum((row) => row.cost).toFixed(4)} at paid list prices`,
  );
  for (const row of usage) {
    console.log(`    ${row.model}: ${row.calls} calls (${row.failed} failed), ${row.inputTokens} in / ${row.outputTokens} out, $${row.cost.toFixed(4)}`);
  }
  console.log(
    `\nAll time: ${totals.researched} companies researched · ${totals.fits} fit the profile (target: at least 30) · ${totals.ready} ready for outreach · ${totals.needsReview} with a gate to check`,
  );

  const removedFacts = sameBusiness.filter((report) => report.rejected > 0);
  if (removedFacts.length > 0) {
    console.log("\nFacts removed by the same-business check (kept in the database, marked not verified, with the reason)");
    for (const report of removedFacts) {
      console.log(`  ${report.name}: ${tierText(report.before)} → ${tierText(report.after)}`);
      for (const item of report.removed) console.log(`    - [${item.category}] ${item.fact}\n      ${item.sourceUrl}\n      ${item.reason}`);
    }
  }

  if (rechecks.length > 0) {
    console.log("\nRe-qualified (size check)");
    const rows = [["Company", "Domain", "Before", "After", "Size"]];
    for (const report of rechecks) {
      rows.push([report.name, report.domain, tierText(report.before), tierText(report.after), report.size ? SIZE_LABELS[report.size.verdict] : "-"]);
    }
    console.log(table(rows));
  }

  if (reports.some((report) => report.status !== "skipped")) {
    console.log("\nCompanies");
    const rows = [["Company", "Domain", "Tier", "Score", "Size", "Verified facts", "Rejected quotes"]];
    for (const report of reports.filter((r) => r.status !== "skipped")) {
      rows.push([
        report.name,
        report.domain ?? "",
        report.status === "done" ? `${TIER_LABELS[report.tier!]}${report.needsReview ? " (review)" : ""}` : "failed",
        report.status === "done" ? String(report.score) : "-",
        report.size ? SIZE_LABELS[report.size.verdict] : "-",
        String(report.verified),
        String(report.rejected),
      ]);
    }
    console.log(table(rows));
  }
  const skipped = reports.filter((report) => report.status === "skipped");
  if (skipped.length > 0) {
    console.log(`\nSkipped brands (not counted): ${skipped.map((r) => `${r.name} (${r.note})`).join("; ")}`);
  }
  if (quotaStop) console.log(`\nResume tomorrow after 09:00 (Algiers time): npm run research -- --limit ${options.limit}`);
}

function sum0(reports: CompanyReport[], key: "verified" | "rejected"): number {
  return reports.reduce((total, report) => total + report[key], 0);
}

main().catch((error: unknown) => {
  console.error("❌ Research failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});


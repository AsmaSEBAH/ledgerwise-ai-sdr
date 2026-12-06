// Research + qualification, from the command line.
//
//   npm run research -- --limit 10      research up to 10 companies (default 10)
//   npm run research -- --force         research companies again, even finished ones
//   npm run research -- --discover      run every discovery search not run yet
//
// Resumable: finished companies are skipped (unless --force), companies that failed or were left
// halfway by a stopped run are picked up first, and every Tavily answer is cached so a rerun costs
// no credits for what it already fetched. One failing company never stops the run.
// Runs with `--conditions=react-server` (see package.json) so it can use the app's server code.
import "./load-env";
import { count, eq, gte, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { candidates, companies, llmCalls, qualifications } from "@/lib/db/schema";
import { TIER_LABELS } from "@/lib/qualify/rubric";
import { isQualified } from "@/lib/qualify/score";
import { runDiscovery } from "@/lib/research/discover";
import {
  candidateFor,
  companiesToRedo,
  newCandidatesInTurn,
  recordFailure,
  researchCandidate,
  researchCompany,
  sourceOf,
  type CompanyReport,
} from "@/lib/research/pipeline";
import { isTavilyFatal, tavilyStats } from "@/lib/research/tavily";

type Options = { limit: number; force: boolean; discover: boolean };

function parseArgs(argv: string[]): Options {
  const options: Options = { limit: 10, force: false, discover: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--force") options.force = true;
    else if (arg === "--discover") options.discover = true;
    else if (arg === "--limit") {
      const value = Number(argv[++i]);
      if (!Number.isInteger(value) || value < 1) throw new Error("--limit needs a whole number, e.g. --limit 10");
      options.limit = value;
    } else throw new Error(`Unknown option "${arg}". Use --limit N, --force or --discover.`);
  }
  return options;
}

const log = (line: string) => console.log(line);

function describe(report: CompanyReport): string {
  if (report.status === "skipped") return `skipped: ${report.note}`;
  if (report.status === "failed") return `FAILED: ${report.note}`;
  const flag = report.needsReview ? " · check a gate" : "";
  return `${TIER_LABELS[report.tier!]} ${report.score}/100${flag} · ${report.verified} verified, ${report.rejected} rejected`;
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
  const tiers = await db.select({ tier: qualifications.tier, needsReview: qualifications.needsReview }).from(qualifications);
  return {
    candidates: candidateCount.n,
    researched: companyCount.n,
    qualified: tiers.filter((row) => isQualified(row.tier)).length,
    needsReview: tiers.filter((row) => isQualified(row.tier) && row.needsReview).length,
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  // The database clock decides which llm_calls rows belong to this run (no clock-skew surprises).
  const result = await getDb().execute<{ now: string }>(sql`select now() as now`);
  const startedAt = new Date(result.rows[0].now);

  console.log(`Research run: up to ${options.limit} companies${options.force ? ", --force" : ""}${options.discover ? ", --discover" : ""}\n`);

  // 1. Discovery: make sure enough brands are waiting (about 3 per company wanted, because some
  //    are skipped: no website found, already known, not a brand's own site).
  console.log("Discovery");
  const discovery = await runDiscovery(options.discover ? Number.POSITIVE_INFINITY : options.limit * 3, log);
  console.log(`  ${discovery.searches} new search${discovery.searches === 1 ? "" : "es"}, ${discovery.added} new brand${discovery.added === 1 ? "" : "s"}\n`);

  // 2. Research, one company at a time.
  console.log("Research");
  const reports: CompanyReport[] = [];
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
    for (const company of await companiesToRedo(options.force)) {
      if (done()) break;
      await handle(`[${researched + 1}/${options.limit}] ${company.name} (${company.domain}) — again`, async () => {
        try {
          return await researchCompany(company, sourceOf(await candidateFor(company.id)), log);
        } catch (error) {
          if (isTavilyFatal(error)) throw error;
          const message = await recordFailure(company.id, error);
          return { name: company.name, domain: company.domain, status: "failed", note: message, verified: 0, rejected: 0 };
        }
      });
    }
    const queue = await newCandidatesInTurn();
    for (const candidate of queue) {
      if (done()) break;
      await handle(`[${researched + 1}/${options.limit}] ${candidate.name} (found by ${candidate.signal.replace("_", " ")} search)`, () =>
        researchCandidate(candidate, log),
      );
    }
  } catch (error) {
    // Only errors that would hit every next company end up here (no Tavily credits, no AI model).
    console.error(`\nStopped early: ${error instanceof Error ? error.message : error}`);
    process.exitCode = 1;
  }

  // 3. Summary
  const finished = reports.filter((report) => report.status === "done");
  const usage = await llmUsageSince(startedAt);
  const totals = await allTimeCounts();
  const sum = (pick: (row: (typeof usage)[number]) => number) => usage.reduce((total, row) => total + pick(row), 0);

  console.log("\nSummary (this run)");
  console.log(`  Brands found: ${discovery.added} new (${totals.candidates} in total)`);
  console.log(
    `  Companies researched: ${finished.length} done, ${reports.filter((r) => r.status === "failed").length} failed, ` +
      `${reports.filter((r) => r.status === "skipped").length} skipped`,
  );
  console.log(
    `  Qualified (Strong or Good fit, no failed gate): ${finished.filter((r) => isQualified(r.tier!)).length}` +
      ` · of those, a gate to check: ${finished.filter((r) => isQualified(r.tier!) && r.needsReview).length}`,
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
  console.log(`\nAll time: ${totals.researched} companies researched, ${totals.qualified} qualified (${totals.needsReview} with a gate to check)`);

  if (reports.some((report) => report.status !== "skipped")) {
    console.log("\nCompanies");
    const rows = [["Company", "Domain", "Tier", "Score", "Verified facts", "Rejected quotes"]];
    for (const report of reports.filter((r) => r.status !== "skipped")) {
      rows.push([
        report.name,
        report.domain ?? "",
        report.status === "done" ? `${TIER_LABELS[report.tier!]}${report.needsReview ? " (review)" : ""}` : "failed",
        report.status === "done" ? String(report.score) : "-",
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
}

function sum0(reports: CompanyReport[], key: "verified" | "rejected"): number {
  return reports.reduce((total, report) => total + report[key], 0);
}

main().catch((error: unknown) => {
  console.error("❌ Research failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});


// Writes a first email for every lead that is ready for outreach (Strong or Good fit with a named
// contact) and has none, one at a time.
//
//   npm run draft              all of them
//   npm run draft -- --limit 5 only the first 5 (best score first)
//
// Safe to run again: a lead that already has an email is skipped. Nothing is sent: drafts wait on
// the "Emails to review" page for a person.
// Runs with `--conditions=react-server` (see package.json) so it can use the app's server code.
import "./load-env";
import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { llmCalls } from "@/lib/db/schema";
import { companiesNeedingDraft, draftFirstEmail } from "@/lib/write/draft";

function parseLimit(argv: string[]): number {
  const at = argv.indexOf("--limit");
  if (at === -1) return Number.POSITIVE_INFINITY;
  const value = Number(argv[at + 1]);
  if (!Number.isInteger(value) || value < 1) throw new Error("--limit needs a whole number, e.g. --limit 5");
  return value;
}

async function main() {
  const limit = parseLimit(process.argv.slice(2));
  const startedAt = new Date((await getDb().execute<{ now: string }>(sql`select now() as now`)).rows[0].now);
  const waiting = (await companiesNeedingDraft()).slice(0, limit);
  console.log(`Leads ready for outreach without an email: ${waiting.length}\n`);

  const counts = { pending_review: 0, needs_human: 0, skipped: 0, failed: 0 };
  for (const [index, company] of waiting.entries()) {
    process.stdout.write(`[${index + 1}/${waiting.length}] ${company.name} … `);
    try {
      const outcome = await draftFirstEmail(company.id);
      counts[outcome.status] += 1;
      console.log(
        outcome.status === "pending_review"
          ? "ready for review"
          : outcome.status === "needs_human"
            ? `needs a person: ${outcome.reason}`
            : `skipped: ${outcome.reason}`,
      );
    } catch (error) {
      counts.failed += 1;
      console.log(`FAILED: ${(error instanceof Error ? error.message : String(error)).slice(0, 200)}`);
    }
  }

  const usage = await getDb()
    .select({
      calls: sql<number>`count(*)::int`,
      failed: sql<number>`count(*) filter (where not ${llmCalls.ok})::int`,
      cost: sql<number>`coalesce(sum(${llmCalls.estimatedCostUsd}), 0)::float`,
    })
    .from(llmCalls)
    .where(sql`${llmCalls.createdAt} >= ${startedAt.toISOString()} and ${llmCalls.purpose} = 'write_first_email'`);
  console.log(
    `\nSummary: ${counts.pending_review} ready for review, ${counts.needs_human} need a person, ${counts.skipped} skipped, ${counts.failed} failed.` +
      `\nAI calls: ${usage[0].calls} (${usage[0].failed} failed), estimated cost $${usage[0].cost.toFixed(4)} at paid list prices.`,
  );
}

main()
  .then(() => process.exit(0))
  .catch((error: unknown) => {
    console.error("❌ Drafting failed:", error instanceof Error ? error.message : error);
    process.exit(1);
  });

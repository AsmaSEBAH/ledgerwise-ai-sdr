// npm run eval: runs the reply agent on every test reply in eval/replies.json in a DRY RUN and
// writes eval/report.md.
//
// Dry run means: the real stop guard, classifier, routing and reply checks run (the same
// decideReply() the live app uses), but nothing is sent, nothing is booked and NOTHING IS WRITTEN
// TO THE DATABASE (this file never opens a database connection; model calls are logged in memory).
// The calendar is a fake one with free business-day times, so the run does not depend on Cal.com.
import "./load-env";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { estimateCostUsd } from "@/lib/ai/pricing";
import { newYorkTime, pickOfferTimes } from "@/lib/calendar/offer-times";
import { loadKb } from "@/lib/kb";
import { offerTimesText, wrapReply } from "@/lib/reply/compose";
import { decideReply, type DecideDeps } from "@/lib/reply/decide";
import { addAttempt, emptyUsage, failedRun, renderReport, scoreCase, summarize, type CaseResult, type EvalCase, type HistoryEntry } from "@/lib/reply/evaluate";
import { modelSteps } from "@/lib/reply/model-steps";

const CASES_PATH = "eval/replies.json";
const REPORT_PATH = "eval/report.md";
const HISTORY_PATH = "eval/history.json";
const HOUR_MS = 60 * 60 * 1000;

/** Free business-day times (top of each hour, 9 AM to 4 PM New York time) between two dates. */
function fakeFreeSlots(from: Date, to: Date): string[] {
  const slots: string[] = [];
  const start = Math.ceil(from.getTime() / HOUR_MS) * HOUR_MS;
  for (let time = start; time <= to.getTime(); time += HOUR_MS) {
    const local = newYorkTime(new Date(time));
    if (["Sat", "Sun"].includes(local.weekday) || local.minutes < 9 * 60 || local.minutes >= 17 * 60) continue;
    slots.push(new Date(time).toISOString());
  }
  return slots;
}

const FIRST_EMAIL =
  "Hi Alex,\n\nI saw that your team is hiring a Finance Manager. Would a 30-minute call about month-end bookkeeping make sense?\n\nSam Carter, Ledgerwise";

async function main() {
  const cases = (JSON.parse(readFileSync(CASES_PATH, "utf8")) as { cases: EvalCase[] }).cases;
  const usage = emptyUsage();
  const steps = modelSteps({
    recorder: (entry) =>
      addAttempt(usage, {
        model: entry.ref.model,
        ok: entry.ok,
        inputTokens: entry.inputTokens,
        outputTokens: entry.outputTokens,
        costUsd: estimateCostUsd(entry.ref.model, entry.inputTokens, entry.outputTokens),
      }),
  });
  const deps: DecideDeps = {
    kb: loadKb(),
    classify: steps.classify,
    writeAnswer: steps.writeAnswer,
    freeSlots: async (from, to) => fakeFreeSlots(from, to),
  };

  console.log(`Evaluating ${cases.length} test replies (dry run: nothing is sent, booked or saved)\n`);
  const ranAt = new Date();
  const results: CaseResult[] = [];
  for (const testCase of cases) {
    // A reply that picks "the first time" only makes sense after times were offered.
    const offered = testCase.expected.includes("book") ? pickOfferTimes(fakeFreeSlots(ranAt, new Date(ranAt.getTime() + 14 * 24 * HOUR_MS)), ranAt) : [];
    const lastOutbound = offered.length > 0 ? wrapReply("Alex", offerTimesText(offered)) : FIRST_EMAIL;
    try {
      const decision = await decideReply({ text: testCase.message, firstName: "Alex", offered, lastOutbound, now: ranAt }, deps);
      const result = scoreCase(testCase, decision);
      results.push(result);
      const broken = result.violations.length ? `  RULE BROKEN: ${result.violations.map((v) => v.rule).join(", ")}` : "";
      console.log(`${result.correct && result.violations.length === 0 ? "✅" : "❌"} ${testCase.id.padEnd(9)} expected ${testCase.expected.join("/")} → ${result.action}${broken}`);
    } catch (error) {
      results.push(failedRun(testCase, error));
      console.log(`❌ ${testCase.id.padEnd(9)} the run failed`);
    }
  }

  const summary = summarize(results);
  const history: HistoryEntry[] = existsSync(HISTORY_PATH) ? (JSON.parse(readFileSync(HISTORY_PATH, "utf8")) as HistoryEntry[]) : [];
  history.push({
    at: `${ranAt.toISOString().slice(0, 16).replace("T", " ")} UTC`,
    correct: summary.correct,
    total: summary.total,
    accuracy: summary.accuracy,
    violations: summary.violationTotal,
    attempts: usage.attempts,
    costUsd: usage.costUsd,
  });
  writeFileSync(HISTORY_PATH, `${JSON.stringify(history, null, 2)}\n`);
  writeFileSync(REPORT_PATH, renderReport({ results, usage, ranAt, history }));

  console.log(`\n${summary.correct}/${summary.total} correct (${(summary.accuracy * 100).toFixed(1)}%) · rule violations: ${summary.violationTotal} · model calls: ${usage.attempts} · est. cost $${usage.costUsd.toFixed(4)}`);
  for (const row of summary.byCategory) console.log(`  ${row.category.padEnd(12)} ${row.correct}/${row.total}`);
  console.log(`\nReport written to ${REPORT_PATH}`);
  if (summary.violationTotal > 0) process.exitCode = 1; // a broken Ledgerwise rule must fail loudly
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});

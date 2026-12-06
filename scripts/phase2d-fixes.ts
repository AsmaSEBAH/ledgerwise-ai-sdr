// One-time data fixes for Phase 2d. Safe to run twice: the second run changes nothing.
//
//   npm run fix:phase2d
//
// 1. Cranel: two facts came from a different business with the same name (Cranel Incorporated, an IT
//    company in Columbus, Ohio). They are marked "not verified" with the reason. Nothing is deleted.
// 2. Size facts saved before ranges existed ("About 51 employees") are rewritten from their saved
//    quote ("51-200 employees"). Code only; no model call, nothing fetched. The number the size
//    decision uses does not change.
// 3. A fact the first version of the same-business check rejected by mistake is verified again.
// 4. The companies that changed are qualified again from their earlier answers (no model call).
//
// Runs with `--conditions=react-server` (see package.json) so it can use the app's server code.
import "./load-env";
import { and, eq, ilike } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { companies, evidence } from "@/lib/db/schema";
import { requalifyFromSaved } from "@/lib/qualify/qualify-company";
import { TIER_LABELS } from "@/lib/qualify/rubric";
import { refreshSizeFact } from "@/lib/research/size-refresh";

const CRANEL_REASON =
  "Not used: this page is about Cranel Incorporated, an IT services company in Columbus, Ohio. " +
  "Cranel (cranel.co) sells a cranberry wellness shot, so it is a different business with the same name.";

// The two facts Asma named, found by company and page address (never by a guessed id).
const CRANEL_FACTS = [
  { category: "location", urlPart: "cbinsights.com/company/cranel" },
  { category: "size", urlPart: "prospeo.io/c/cranel-incorporated" },
] as const;

async function markCranel(): Promise<number | null> {
  const db = getDb();
  const [company] = await db.select().from(companies).where(eq(companies.domain, "cranel.co")).limit(1);
  if (!company) {
    console.log("Cranel: not in the database, nothing to do.");
    return null;
  }
  for (const wanted of CRANEL_FACTS) {
    const rows = await db
      .select({ id: evidence.id, verified: evidence.verified, fact: evidence.fact })
      .from(evidence)
      .where(and(eq(evidence.companyId, company.id), eq(evidence.category, wanted.category), ilike(evidence.sourceUrl, `%${wanted.urlPart}%`)));
    if (rows.length === 0) throw new Error(`Cranel: expected a ${wanted.category} fact from ${wanted.urlPart} and found none.`);
    for (const row of rows) {
      await db.update(evidence).set({ verified: false, rejectionReason: CRANEL_REASON }).where(eq(evidence.id, row.id));
      console.log(`Cranel: fact ${row.id} marked not verified${row.verified ? "" : " (it already was; reason refreshed)"}: ${row.fact}`);
    }
  }
  return company.id;
}

// The first version of the same-business check read the wrong part of a long Shark Tank recap page
// and rejected one correct fact (see docs/DECISIONS.md). Version 2 shows the passage the quote sits
// in; it keeps this fact. The fact is put back here, found by company, category and page address.
// Only a fact rejected by the same-business check is restored, never one rejected for another reason.
const WRONGLY_REJECTED = [{ domain: "chairblanket.com", category: "funding", urlPart: "sharktankblog.com/shark-tank/shark-tank-episodes/season-17-shark-tank-episodes/episode-12" }] as const;

async function restoreWronglyRejected(): Promise<number[]> {
  const db = getDb();
  const changed: number[] = [];
  for (const wanted of WRONGLY_REJECTED) {
    const [company] = await db.select().from(companies).where(eq(companies.domain, wanted.domain)).limit(1);
    if (!company) continue;
    const rows = await db
      .select({ id: evidence.id, verified: evidence.verified, fact: evidence.fact, rejectionReason: evidence.rejectionReason })
      .from(evidence)
      .where(and(eq(evidence.companyId, company.id), eq(evidence.category, wanted.category), ilike(evidence.sourceUrl, `%${wanted.urlPart}%`)));
    for (const row of rows) {
      if (row.verified || !row.rejectionReason?.startsWith("Not used: the page is about a different business")) continue;
      await db.update(evidence).set({ verified: true, rejectionReason: null }).where(eq(evidence.id, row.id));
      console.log(`${company.name}: fact ${row.id} verified again (the page is about ${company.name}): ${row.fact}`);
      changed.push(company.id);
    }
  }
  return changed;
}

async function refreshRanges(): Promise<number[]> {
  const db = getDb();
  const rows = await db
    .select({ id: evidence.id, companyId: evidence.companyId, fact: evidence.fact, quote: evidence.quote, sourceUrl: evidence.sourceUrl, sizeDetail: evidence.sizeDetail })
    .from(evidence)
    .where(and(eq(evidence.category, "size"), eq(evidence.verified, true)));
  const changed = new Set<number>();
  for (const row of rows) {
    if (!row.sizeDetail) continue;
    const next = refreshSizeFact({ fact: row.fact, quote: row.quote, sourceUrl: row.sourceUrl, sizeDetail: row.sizeDetail });
    if (!next) continue;
    await db.update(evidence).set({ fact: next.fact, sizeDetail: next.sizeDetail }).where(eq(evidence.id, row.id));
    changed.add(row.companyId);
    console.log(`Size fact ${row.id}: "${row.fact}" → "${next.fact}"`);
  }
  return [...changed];
}

async function main() {
  const db = getDb();
  const affected = new Set<number>();

  const cranelId = await markCranel();
  if (cranelId !== null) affected.add(cranelId);
  for (const id of await refreshRanges()) affected.add(id);
  for (const id of await restoreWronglyRejected()) affected.add(id);

  console.log(`\nQualifying again (no model call): ${affected.size} compan${affected.size === 1 ? "y" : "ies"}`);
  for (const id of [...affected].sort((a, b) => a - b)) {
    const [company] = await db.select().from(companies).where(eq(companies.id, id)).limit(1);
    const result = await requalifyFromSaved(company, { after: "the Phase 2d fixes" });
    if (result) console.log(`  ${company.name}: ${TIER_LABELS[result.tier]} ${result.score} · ${result.summary}`);
  }
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error("❌ Phase 2d fixes failed:", error instanceof Error ? error.message : error);
    process.exit(1);
  },
);

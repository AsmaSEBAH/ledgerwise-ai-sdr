// Corrects a company's official website by hand, when research picked the wrong one.
//
//   npm run fix:website -- <wrong website> <right website>
//   npm run fix:website -- sharktanksuccess.com deviledeggco.com
//
// Code still checks the new address before anything changes: a real host name, not a marketplace,
// fan, review or directory site, not already used by another company, and a home page whose title or
// site name names the brand. Then the company and its discovery record point at the new site, and
// the change is written to the audit log with the old and the new address.
// It does not research again (that uses the AI quota): run `npm run research -- --force --only <right website>`.
// Safe to run twice: the second run finds nothing to change.
import "./load-env";
import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { candidates, companies } from "@/lib/db/schema";
import { logEvent } from "@/lib/events";
import { homepageNamesBrand, isBlockedDomain, normalizeDomain } from "@/lib/research/domain";
import { fetchDirect } from "@/lib/research/fetch-page";

async function main() {
  const [wrongArg, rightArg] = process.argv.slice(2);
  const wrong = normalizeDomain(wrongArg ?? "");
  const right = normalizeDomain(rightArg ?? "");
  if (!wrong || !right) throw new Error("Usage: npm run fix:website -- <wrong website> <right website>");
  if (isBlockedDomain(right)) throw new Error(`${right} is a marketplace, fan, review or directory site, not a brand's own website.`);

  const db = getDb();
  const [company] = await db.select().from(companies).where(eq(companies.domain, wrong)).limit(1);
  if (!company) {
    const [done] = await db.select({ name: companies.name }).from(companies).where(eq(companies.domain, right)).limit(1);
    console.log(done ? `Nothing to change: ${done.name} already uses ${right}.` : `No company uses ${wrong}.`);
    return;
  }
  const [other] = await db.select({ name: companies.name }).from(companies).where(eq(companies.domain, right)).limit(1);
  if (other) throw new Error(`${right} already belongs to ${other.name}.`);

  const home = await fetchDirect(`https://${right}/`);
  if (!home.ok || !homepageNamesBrand(company.name, home.body)) {
    throw new Error(`The home page of ${right} does not name ${company.name}, so it was not changed.`);
  }

  await db.update(companies).set({ domain: right, websiteUrl: `https://${right}` }).where(eq(companies.id, company.id));
  await db.update(candidates).set({ domain: right }).where(eq(candidates.companyId, company.id));
  await logEvent({
    actor: "human",
    action: "company.website_corrected",
    reason: `Website corrected by hand: ${wrong} is not ${company.name}'s own site; ${right} is (its home page names the brand). Research it again to replace the facts.`,
    companyId: company.id,
    data: { from: wrong, to: right },
  });
  console.log(`${company.name}: website changed from ${wrong} to ${right}.`);
  console.log(`Next: npm run research -- --force --only ${right}`);
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error("❌", error instanceof Error ? error.message : error);
    process.exit(1);
  },
);

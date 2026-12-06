import "server-only";
import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { companies, contacts, evidence } from "@/lib/db/schema";

// "A named contact" in ONE place: a person saved for the company whose name and role come from a
// quote that was verified on the page. Without one there is nobody to write to, so the lead is not
// "ready for outreach" (see definitions.ts). The research step only saves a person when the role is
// a decision maker (founder, owner, CEO, COO, operations or finance lead).

/**
 * SQL condition for a query that has `companies` in its FROM clause: this company has a named
 * contact whose source quote is verified.
 */
export const hasNamedContact = sql`exists (
  select 1 from ${contacts}
  inner join ${evidence} on ${evidence.id} = ${contacts.evidenceId}
  where ${contacts.companyId} = ${companies.id} and ${evidence.verified} = true
)`;

/** The ids of every company that has a named contact (same rule as the SQL condition above). */
export async function companiesWithNamedContact(): Promise<Set<number>> {
  const rows = await getDb().select({ id: companies.id }).from(companies).where(hasNamedContact);
  return new Set(rows.map((row) => row.id));
}

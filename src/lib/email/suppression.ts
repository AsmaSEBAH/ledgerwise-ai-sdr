// "Never contact again": the rule behind every send. Pure matching; the lists come from the database.
import { domainOfEmail } from "./addresses";

export type SuppressionRow = { kind: "email" | "domain"; value: string };

/**
 * Is this address (or its company) on the do-not-contact list? `companyDomain` is the company's
 * website, which can differ from the domain of the address.
 */
export function findSuppression(
  rows: SuppressionRow[],
  address: string,
  companyDomain?: string | null,
): SuppressionRow | null {
  const email = address.trim().toLowerCase();
  const domains = new Set([domainOfEmail(email), companyDomain?.trim().toLowerCase()].filter((d): d is string => Boolean(d)));
  return rows.find((row) => (row.kind === "email" ? row.value === email : domains.has(row.value))) ?? null;
}

/** What to store when someone asks us to stop: their address, and their whole company. */
export function suppressionsFor(address: string, companyDomain: string | null): SuppressionRow[] {
  const rows: SuppressionRow[] = [{ kind: "email", value: address.trim().toLowerCase() }];
  if (companyDomain) rows.push({ kind: "domain", value: companyDomain.trim().toLowerCase() });
  return rows;
}

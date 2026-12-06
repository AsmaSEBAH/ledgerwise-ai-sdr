// Size facts saved before Phase 2d show one number ("About 51 employees") even when the quote says
// "51-200 employees". The quote is still saved, so code can read it again and rewrite the fact.
// Pure function: no database, no model, nothing fetched.
import type { SizeDetail } from "@/lib/db/schema";
import { describeSize, sizeSource } from "@/lib/qualify/size";
import { checkSizeFact } from "./size-facts";

export type SavedSizeFact = { fact: string; quote: string; sourceUrl: string; sizeDetail: SizeDetail };

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/**
 * The fact sentence and detail the size check would write today for this saved quote, or null when
 * nothing changes (a public or owned company, a quote that no longer passes, or already up to date).
 * The number used by the size decision (`value`, the lower end) never changes.
 */
export function refreshSizeFact(saved: SavedSizeFact): { fact: string; sizeDetail: SizeDetail } | null {
  const { kind, value, estimate } = saved.sizeDetail;
  if (kind !== "employees" && kind !== "revenue") return null;

  const check = checkSizeFact(kind, value, saved.quote);
  // The same number must still be found in the quote; otherwise leave the fact exactly as it is.
  if (!check.ok || check.value !== value) return null;

  const sizeDetail: SizeDetail = { kind, value, estimate, high: check.high, orMore: check.orMore };
  const fact = capitalize(`${describeSize(sizeDetail)} (${sizeSource({ estimate, sourceUrl: saved.sourceUrl })}).`);
  // Rows saved before ranges existed have no high / orMore: undefined means null / false.
  const unchanged = (saved.sizeDetail.high ?? null) === sizeDetail.high && (saved.sizeDetail.orMore ?? false) === sizeDetail.orMore;
  if (fact === saved.fact && unchanged) return null;
  return { fact, sizeDetail };
}

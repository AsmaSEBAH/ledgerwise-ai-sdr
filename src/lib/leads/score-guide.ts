// "How scores work", for the Leads page. Pure: it READS the numbers from the rubric (the one file
// that decides every score), so this panel cannot drift from what the code really does. Only the
// plain-English sentences are written here.
import { CRITERIA, GOOD_FIT_MIN, MAX_SCORE, SIZE_LIMITS, STRONG_FIT_MIN, WEAK_FIT_MIN, WHY_NOW_CAP, type CriterionKey } from "@/lib/qualify/rubric";

export type GuideRow = { label: string; text: string; points: number };

export type ScoreGuide = {
  /** Requirements: they earn no points, but a company that fails one is "Not a fit". */
  requirements: { label: string; text: string }[];
  /** Always worth points when confirmed. */
  basics: GuideRow[];
  /** Reasons to write now. Together they count for at most `whyNowCap`. */
  whyNow: GuideRow[];
  whyNowCap: number;
  maxScore: number;
  tiers: { label: string; range: string; text: string }[];
  /** Short rules that apply to every row. */
  notes: string[];
};

const million = (n: number) => `$${n / 1_000_000} million`;

const row = (key: CriterionKey, label: string, text: string): GuideRow => ({ label, text, points: CRITERIA[key].points });

export function scoreGuide(): ScoreGuide {
  const size = SIZE_LIMITS;
  return {
    requirements: [
      { label: "Based in the US", text: "A company outside the US is Not a fit. If the assistant cannot tell, the lead stays and shows “Check location”." },
      { label: "Sells online", text: "On its own website, Shopify, Amazon or similar. A company that does not sell online is Not a fit. If it cannot tell, the lead shows “Check: sells online”." },
      {
        label: "Not too big",
        text: `More than ${size.tooBigEmployees} people, more than ${million(size.tooBigRevenueUsd)} a year, publicly traded or owned by a large group means Not a fit: it already has a finance team.`,
      },
      {
        label: "Not too small",
        text: `Fewer than ${size.tooSmallEmployees} people, or under $${size.tooSmallRevenueUsd / 1000},000 a year, means Not a fit: there is too little to keep books for.`,
      },
    ],
    basics: [
      row("sells_direct_online", "Sells directly to customers online", "Its own online store, not only through other sellers."),
      row("amazon_or_wholesale", "Also sells on Amazon or wholesale", "More channels means more transactions to keep straight."),
      {
        label: "The right size",
        text: `About ${size.fitEmployees.min} to ${size.fitEmployees.max} people, or ${million(size.fitRevenueUsd.min)} to ${million(size.fitRevenueUsd.max)} a year. If the size is not public, it earns ${CRITERIA.size_fits.unknownPoints} of ${CRITERIA.size_fits.points} points.`,
        points: CRITERIA.size_fits.points,
      },
      row("contact_found", "A decision maker is named", "A founder, COO or finance lead, with the page that names them."),
    ],
    whyNow: [
      row("hiring_finance_ops", "Hiring for finance or operations", "A job post for finance, accounting, bookkeeping or operations."),
      row("recent_funding", "Raised money in the last 2 years", "For example a seed round or a Series A, with its date."),
      row("new_channel", "Expanding into a new channel", "Retail stores, wholesale, Amazon or new countries, in about the last 12 months."),
    ],
    whyNowCap: WHY_NOW_CAP,
    maxScore: MAX_SCORE,
    tiers: [
      { label: "Strong fit", range: `${STRONG_FIT_MIN} or more`, text: "Ready for outreach once a decision maker is named." },
      { label: "Good fit", range: `${GOOD_FIT_MIN} to ${STRONG_FIT_MIN - 1}`, text: "Ready for outreach once a decision maker is named." },
      { label: "Weak fit", range: `${WEAK_FIT_MIN} to ${GOOD_FIT_MIN - 1}`, text: "Fits the profile, but not ready: no email is written." },
      { label: "Not a fit", range: `under ${WEAK_FIT_MIN}, or a failed requirement`, text: "No email is written." },
    ],
    notes: [
      "A fact earns points only when the assistant found it with a source (a link and the exact words). Anything it could not confirm earns no points.",
      "The assistant reads the pages and answers yes, no or not confirmed. The points and the tier are added up by the app, not by the AI.",
    ],
  };
}

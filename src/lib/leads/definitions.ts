// What "fits" means, in one place (Phase 2d). Pure functions: no database.
//
// The case asks for companies that FIT THE PROFILE (US online brand, about the right size) and to
// say how well. A "why now" signal (hiring, funding, a new channel) is a reason to write NOW, not
// part of the profile.
//
//   Fits the profile    = Strong, Good or Weak fit. A failed requirement (not in the US, does not
//                         sell online, too big) always makes the tier "Not a fit".
//   Ready for outreach  = Strong or Good fit AND a named contact with a verified source (there must
//                         be someone to write to). Only these get a first email. A "why now" signal
//                         is NOT required: without one, the email uses another specific verified
//                         fact (see src/lib/write/specific.ts).
//   Lower priority      = fits the profile but is not ready: a Weak fit, or a Strong or Good fit
//                         with no named contact yet.
import type { Tier } from "@/lib/qualify/score";
import { isQualified } from "@/lib/qualify/score";

export function fitsProfile(tier: Tier): boolean {
  return tier !== "not_a_fit";
}

/** `hasNamedContact`: see contacts.ts (the same rule, in SQL, is used by the Leads lists). */
export function readyForOutreach(tier: Tier, hasNamedContact: boolean): boolean {
  return isQualified(tier) && hasNamedContact;
}

/** A lead that fits the profile but whose location or online store the assistant could not confirm. */
export function needsACheck(tier: Tier, needsReview: boolean): boolean {
  return fitsProfile(tier) && needsReview;
}

export type LeadTab = "ready" | "lower" | "review" | "not_a_fit" | "all";

export const LEAD_TABS: { tab: LeadTab; label: string; line: string; emptyTitle: string }[] = [
  {
    tab: "ready",
    label: "Ready for outreach",
    line: "Strong or Good fits with a named contact. The assistant writes a first email for each one, and nothing is sent until you approve it.",
    emptyTitle: "No leads are ready for outreach yet",
  },
  {
    tab: "lower",
    label: "Fits (lower priority)",
    line: "They match Ledgerwise's profile but are not ready for outreach: they score lower, or no decision maker is named yet. No email is written for them.",
    emptyTitle: "No lower-priority fits",
  },
  {
    tab: "review",
    label: "Needs a check",
    line: "They match the profile, but the assistant could not confirm where the company is based or that it sells online. A quick look decides.",
    emptyTitle: "Nothing needs a check",
  },
  {
    tab: "not_a_fit",
    label: "Not a fit",
    line: "Too big or too small, based outside the US, not selling online, or a very low score. No email is written for them.",
    emptyTitle: "No companies were ruled out",
  },
  {
    tab: "all",
    label: "All",
    line: "Every company the assistant has researched so far.",
    emptyTitle: "No leads yet",
  },
];

/** The tab named in a link. Anything unknown (including the old "qualified") opens "Ready for outreach". */
export function readTab(value: string | string[] | undefined): LeadTab {
  const wanted = Array.isArray(value) ? value[0] : value;
  return LEAD_TABS.find((item) => item.tab === wanted)?.tab ?? "ready";
}

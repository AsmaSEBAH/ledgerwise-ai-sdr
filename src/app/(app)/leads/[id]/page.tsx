import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, CircleAlert, ExternalLink } from "lucide-react";
import { CheckBadges, FitBadge } from "@/components/leads/fit-badge";
import { SourceQuote } from "@/components/leads/source-quote";
import { WhyNowChips } from "@/components/leads/why-now-chips";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { CriterionJudgment } from "@/lib/db/schema";
import { formatNewYork } from "@/lib/format";
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  checkWarnings,
  criterionLabel,
  isGate,
  VERDICT_LABELS,
  whyNowChips,
} from "@/lib/leads/present";
import { readyForOutreach } from "@/lib/leads/definitions";
import { getLead, type EvidenceItem, type LeadDetail } from "@/lib/leads/queries";
import { readFlash } from "@/lib/flash";
import { emailStateOfLead } from "@/lib/write/queries";
import { CRITERIA, WHY_NOW_CAP, type CriterionKey } from "@/lib/qualify/rubric";
import { isQualified, sumPoints } from "@/lib/qualify/score";
import { cn } from "@/lib/utils";
import { WriteEmailButton } from "./write-email-button";

export const metadata: Metadata = { title: "Lead" };

// "Write email" calls the AI, which can take a while.
export const maxDuration = 60;

const VERDICT_STYLES: Record<CriterionJudgment["verdict"], string> = {
  yes: "border-emerald-200 bg-emerald-50 text-emerald-800",
  no: "border-rose-200 bg-rose-50 text-rose-800",
  unknown: "border-border bg-muted text-muted-foreground",
};

/** The verified evidence a criterion cites (anything not verified was never loaded). */
function sourcesOf(lead: LeadDetail, ids: number[]): EvidenceItem[] {
  return ids.map((id) => lead.evidence.get(id)).filter((item): item is EvidenceItem => Boolean(item));
}

function firstOf(lead: LeadDetail, category: string): EvidenceItem | undefined {
  return [...lead.evidence.values()].find((item) => item.category === category);
}

function FactCard({ title, item, missing }: { title: string; item: EvidenceItem | undefined; missing: string }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{title}</CardTitle>
      </CardHeader>
      <CardContent>
        {item ? (
          <>
            <p className="text-sm">{item.fact}</p>
            <SourceQuote item={item} />
          </>
        ) : (
          <p className="text-sm text-muted-foreground">{missing}</p>
        )}
      </CardContent>
    </Card>
  );
}

function pointsText(item: CriterionJudgment): string {
  if (isGate(item.criterion)) return "Required";
  const rule = CRITERIA[item.criterion as CriterionKey];
  return `${item.points} / ${rule?.points ?? 0}`;
}

function CriterionRow({ lead, item }: { lead: LeadDetail; item: CriterionJudgment }) {
  const sources = sourcesOf(lead, item.evidenceIds);
  return (
    <li className="space-y-2 py-4 first:pt-0 last:pb-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{criterionLabel(item.criterion)}</span>
          <Badge variant="outline" className={VERDICT_STYLES[item.verdict]}>
            {VERDICT_LABELS[item.verdict]}
          </Badge>
        </div>
        <span className={cn("text-sm tabular-nums", isGate(item.criterion) ? "text-muted-foreground" : "font-medium")}>
          {pointsText(item)}
        </span>
      </div>
      <p className="text-sm text-muted-foreground">{item.reason}</p>
      {sources.length > 0 ? (
        <div className="space-y-2">
          {sources.map((source) => (
            <SourceQuote key={source.id} item={source} />
          ))}
        </div>
      ) : null}
    </li>
  );
}

export default async function LeadPage(props: PageProps<"/leads/[id]">) {
  const { id } = await props.params;
  const leadId = Number(id);
  if (!Number.isInteger(leadId) || leadId < 1) notFound();
  const lead = await getLead(leadId);
  if (!lead) notFound();

  // Ready for outreach = Strong or Good fit AND a named contact. A Strong or Good fit with nobody to
  // write to gets an explanation instead of a "Write email" button.
  const ready = readyForOutreach(lead.tier, lead.contacts.length > 0);
  const noContactYet = isQualified(lead.tier) && !ready;
  const emailState = ready ? await emailStateOfLead(lead.id) : null;
  const flash = await readFlash("lead");
  const leadFlash = flash?.ref === lead.id ? flash : null;
  const points = sumPoints(lead.criteria);
  const chips = whyNowChips(lead.criteria);
  const whyNow = lead.criteria.filter((item) => CRITERIA[item.criterion as CriterionKey]?.whyNow && item.verdict === "yes");
  const unclearGates = lead.criteria.filter((item) => isGate(item.criterion) && item.verdict === "unknown");
  const checks = checkWarnings(lead.criteria, lead.tier);
  const contact = lead.contacts[0];
  const groups = CATEGORY_ORDER.map((category) => ({
    category,
    items: [...lead.evidence.values()].filter((item) => item.category === category),
  })).filter((group) => group.items.length > 0);

  return (
    <>
      <Link
        href="/leads"
        className="inline-flex items-center gap-1 text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
      >
        <ArrowLeft className="size-4" aria-hidden />
        All leads
      </Link>

      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-tight">{lead.name}</h1>
          <FitBadge tier={lead.tier} />
          <span className="text-sm tabular-nums text-muted-foreground">{lead.score}/100</span>
          <CheckBadges checks={checks} />
        </div>
        <a
          href={lead.websiteUrl ?? `https://${lead.domain}`}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
        >
          {lead.domain}
          <ExternalLink className="size-3.5" aria-hidden />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
        <p className="max-w-3xl text-muted-foreground">{lead.summary}</p>
      </div>

      {emailState ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">First email</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            {emailState === "waiting" ? (
              <p className="text-sm">
                An email for this lead is waiting for your review.{" "}
                <Link href="/review" className="font-medium text-primary underline-offset-4 hover:underline">
                  Open Emails to review
                </Link>
              </p>
            ) : emailState === "sent" ? (
              <p className="text-sm text-muted-foreground">
                The first email was sent (demo mode: stored, never delivered). See{" "}
                <Link href="/conversations" className="font-medium text-primary underline-offset-4 hover:underline">
                  Conversations
                </Link>
                .
              </p>
            ) : (
              <>
                <p className="text-sm text-muted-foreground">
                  The assistant writes a short email from the verified facts above. You read and approve it before anything is sent.
                </p>
                <WriteEmailButton companyId={lead.id} label={emailState === "rejected" ? "Write a new email" : "Write email"} />
                {leadFlash ? (
                  <p role="status" className="text-sm text-destructive">
                    {leadFlash.message}
                  </p>
                ) : null}
              </>
            )}
          </CardContent>
        </Card>
      ) : noContactYet ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">First email</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              This company fits the profile, but no decision maker is named yet, so there is nobody to write to. No email is written until a
              founder, owner, COO or finance lead is found with a source.
            </p>
          </CardContent>
        </Card>
      ) : null}

      {lead.needsReview ? (
        <div role="note" className="flex gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950">
          <CircleAlert className="mt-0.5 size-5 shrink-0" aria-hidden />
          <div className="space-y-1 text-sm">
            <p className="font-medium">
              {lead.tier === "strong" || lead.tier === "good" ? "Please check this lead before approving an email" : "Please check this lead"}
            </p>
            <p>
              The assistant could not confirm:{" "}
              {unclearGates.map((item) => criterionLabel(item.criterion).toLowerCase()).join(" and ")}. The lead still
              fits the profile
              {lead.tier === "strong" || lead.tier === "good" ? ", and the email review screen shows the same warning" : ""}.
              Look at the company&apos;s website, then decide.
            </p>
          </div>
        </div>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2">
        <FactCard title="What they sell" item={firstOf(lead, "products")} missing="Not found on the pages we read." />
        <FactCard title="Location" item={firstOf(lead, "location")} missing="Not found on the pages we read." />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_20rem]">
        <Card>
          <CardHeader>
            <CardTitle>Why this score</CardTitle>
            <CardDescription>
              Each point comes from a fact with its source. Anything we could not confirm earns no points
              (except company size, which earns 10 of 25 when unknown). A company that is clearly too big
              (more than about 100 people or $20 million a year) is not a fit: it already has a finance team. One that is
              clearly too small (fewer than 3 people or under about $500,000 a year) is not a fit either.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {lead.criteria.map((item) => (
                <CriterionRow key={item.criterion} lead={lead} item={item} />
              ))}
            </ul>
            <div className="mt-4 space-y-1 border-t pt-4 text-sm">
              {points.capApplied ? (
                <p className="text-muted-foreground">
                  Why-now signals add up to {points.whyNowRaw} points; together they count for at most {WHY_NOW_CAP}.
                </p>
              ) : null}
              <p className="flex justify-between font-medium">
                <span>Total</span>
                <span className="tabular-nums">{lead.score} / 100</span>
              </p>
            </div>
          </CardContent>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Why now</CardTitle>
            </CardHeader>
            <CardContent>
              <WhyNowChips chips={chips} emptyText="No buying signal found yet." />
              {whyNow.map((item) => (
                <div key={item.criterion} className="space-y-2">
                  <p className="text-sm">{item.reason}</p>
                  {sourcesOf(lead, item.evidenceIds).map((source) => (
                    <SourceQuote key={source.id} item={source} />
                  ))}
                </div>
              ))}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Contact</CardTitle>
            </CardHeader>
            <CardContent>
              {contact ? (
                <>
                  <div>
                    <p className="font-medium">{contact.name}</p>
                    <p className="text-sm text-muted-foreground">{contact.role}</p>
                  </div>
                  {sourcesOf(lead, [contact.evidenceId]).map((source) => (
                    <SourceQuote key={source.id} item={source} />
                  ))}
                  {lead.contacts.length > 1 ? (
                    <p className="text-xs text-muted-foreground">
                      Also named: {lead.contacts.slice(1).map((person) => `${person.name} (${person.role})`).join(", ")}
                    </p>
                  ) : null}
                </>
              ) : (
                <p className="text-sm text-muted-foreground">No founder, COO or finance lead found yet.</p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Everything we found</CardTitle>
          <CardDescription>
            Every fact below shows the exact words from its source page. Facts whose words we could not find on the page
            are never shown.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          {groups.length === 0 ? (
            <p className="text-sm text-muted-foreground">No facts could be confirmed for this company.</p>
          ) : (
            groups.map((group) => (
              <section key={group.category} className="space-y-2">
                <h2 className="text-sm font-semibold">{CATEGORY_LABELS[group.category]}</h2>
                <ul className="space-y-3">
                  {group.items.map((item) => (
                    <li key={item.id} className="space-y-1.5">
                      <p className="text-sm">{item.fact}</p>
                      <SourceQuote item={item} />
                    </li>
                  ))}
                </ul>
              </section>
            ))
          )}
          {lead.researchedAt ? (
            <p className="border-t pt-4 text-xs text-muted-foreground">Researched {formatNewYork(lead.researchedAt)}.</p>
          ) : null}
        </CardContent>
      </Card>
    </>
  );
}

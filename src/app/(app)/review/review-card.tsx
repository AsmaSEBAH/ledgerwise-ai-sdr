"use client";

import Link from "next/link";
import { useFormStatus } from "react-dom";
import { CircleAlert, CircleCheck, Send } from "lucide-react";
import { CheckBadges, FitBadge } from "@/components/leads/fit-badge";
import { SourceQuote } from "@/components/leads/source-quote";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { SIZE_WARNING, sizeWarningText } from "@/lib/leads/present";
import type { ReviewItem } from "@/lib/write/queries";
import { reviewEmailAction } from "./actions";

// What each automatic check is called on screen (the code names stay out of the UI).
const CHECK_LABELS: Record<string, string> = {
  no_price: "No prices or money amounts",
  evidence: "Only verified facts",
  specific_fact: "Uses a specific fact about the company",
  length: "Under 90 words",
  mentions_company: "Names the company",
  signature_and_stop_line: "Signed, with the stop line",
  no_invented_numbers: "No invented numbers",
  no_relative_time: "No “recently” or “this year” (dates are written out)",
  dates_match_sources: "Dates match the sources",
  opening_grounded: "Says only what the facts say about the company",
  general_is_general: "The general sentence is about brands in general",
  offer_grounded: "Says only approved things about Ledgerwise",
  opens_with_why_now: "Opens with the dated reason to write now",
  subject_specific: "Subject is about the fact",
};

/** The three buttons. They are disabled while the form is being sent, so nothing is sent twice. */
function Buttons() {
  const { pending } = useFormStatus();
  return (
    <div className="flex flex-wrap items-end gap-3">
      <Button type="submit" name="intent" value="approve" disabled={pending}>
        <Send aria-hidden />
        {pending ? "Working…" : "Approve & send"}
      </Button>
      <Button type="submit" name="intent" value="save" variant="outline" disabled={pending}>
        Save edit
      </Button>
      <div className="ml-auto flex flex-wrap items-end gap-2">
        <Input name="reason" placeholder="Why? (optional)" aria-label="Reason for rejecting (optional)" maxLength={300} className="w-56" />
        <Button type="submit" name="intent" value="reject" variant="outline" disabled={pending}>
          Reject
        </Button>
      </div>
    </div>
  );
}

export function ReviewCard({ item, flash }: { item: ReviewItem; flash: { ok: boolean; message: string } | null }) {
  const failed = item.checks.filter((check) => !check.passed);

  return (
    <Card>
      <CardHeader className="space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <CardTitle className="text-xl">
            <Link href={`/leads/${item.company.id}`} className="underline-offset-4 hover:text-primary hover:underline">
              {item.company.name}
            </Link>
          </CardTitle>
          <FitBadge tier={item.tier} />
          <span className="text-sm tabular-nums text-muted-foreground">{item.score}/100</span>
          <CheckBadges checks={item.warnings} />
        </div>
        <p className="text-sm text-muted-foreground">
          To: <span className="font-medium text-foreground">{item.contact.named ? item.contact.name : "no named contact (greeting: “Hi there”)"}</span>
          {item.contact.named && item.contact.role ? `, ${item.contact.role}` : ""} · {item.toEmail}{" "}
          <span className="whitespace-nowrap">(demo address: nothing is delivered)</span>
        </p>
      </CardHeader>

      <CardContent className="space-y-5">
        {item.warnings.includes(SIZE_WARNING) ? (
          <p role="note" className="flex gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            {sizeWarningText(item.company.name)}
          </p>
        ) : null}

        {item.status === "needs_human" ? (
          <div role="alert" className="flex gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
            <CircleAlert className="mt-0.5 size-5 shrink-0" aria-hidden />
            <div className="space-y-1">
              <p className="font-medium">The assistant could not write a safe email for this lead</p>
              <p>
                {failed.map((check) => check.detail ?? check.check).join(" ")} Fix the text below, or reject it.
              </p>
            </div>
          </div>
        ) : null}

        <form action={reviewEmailAction.bind(null, item.id)} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor={`subject-${item.id}`} className="text-sm font-medium">
              Subject
            </label>
            <Input id={`subject-${item.id}`} name="subject" defaultValue={item.subject} maxLength={300} required />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={`body-${item.id}`} className="text-sm font-medium">
              Email
            </label>
            <Textarea id={`body-${item.id}`} name="body" defaultValue={item.body} rows={12} className="font-mono text-sm leading-relaxed" required />
          </div>

          <Buttons />

          {flash ? (
            <p role="status" className={flash.ok ? "text-sm text-emerald-700" : "text-sm text-destructive"}>
              {flash.message}
            </p>
          ) : null}
        </form>

        <section aria-label="Automatic checks" className="flex flex-wrap gap-1.5">
          {item.checks.map((check) => (
            <Badge
              key={check.check}
              variant="outline"
              className={check.passed ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-rose-200 bg-rose-50 text-rose-800"}
            >
              {check.passed ? <CircleCheck aria-hidden data-icon="inline-start" /> : <CircleAlert aria-hidden data-icon="inline-start" />}
              {CHECK_LABELS[check.check] ?? check.check}
            </Badge>
          ))}
        </section>

        <section className="space-y-2" aria-label="Facts used">
          <h3 className="text-sm font-semibold">Facts used</h3>
          {item.facts.length === 0 ? (
            <p className="text-sm text-muted-foreground">This email cites no verified fact.</p>
          ) : (
            <ul className="space-y-3">
              {item.facts.map((fact) => (
                <li key={fact.id} className="space-y-1.5">
                  <p className="text-sm">{fact.fact}</p>
                  <SourceQuote item={fact} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </CardContent>
    </Card>
  );
}

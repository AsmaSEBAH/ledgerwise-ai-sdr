import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft, ArrowRight, CircleCheck, FlaskConical, MailCheck } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { FitBadge } from "@/components/leads/fit-badge";
import { PageHeader } from "@/components/page-header";
import { buttonVariants } from "@/components/ui/button";
import { readFlash } from "@/lib/flash";
import { listReviewItems } from "@/lib/write/queries";
import { queuePosition, readEmailParam } from "@/lib/write/queue";
import { cn } from "@/lib/utils";
import { ReviewCard } from "./review-card";

export const metadata: Metadata = { title: "Emails to review" };

const NOTICES: Record<string, string> = {
  sent: "Email approved and sent (demo mode: stored, never delivered). A conversation was started.",
  rejected: "Email rejected.",
  drafted: "The email is ready for your review below.",
};

const emailHref = (id: number) => `/review?email=${id}`;

export default async function ReviewPage(props: PageProps<"/review">) {
  const searchParams = await props.searchParams;
  const notice = typeof searchParams.notice === "string" ? NOTICES[searchParams.notice] : undefined;
  const [items, flash] = await Promise.all([listReviewItems(), readFlash("review")]);

  // One email at a time: read, edit, approve or reject, then straight to the next.
  const where = queuePosition(
    items.map((item) => item.id),
    readEmailParam(searchParams.email),
  );
  const current = where ? items.find((item) => item.id === where.currentId) : undefined;

  return (
    <>
      <PageHeader
        title="Emails to review"
        description="First emails written by the assistant. Read, edit, then approve or reject. No first email goes out without your approval."
      />

      <div role="note" className="flex items-center gap-3 rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-950">
        <FlaskConical className="size-5 shrink-0" aria-hidden />
        <p>
          <span className="font-medium">Demo mode:</span> emails are stored, never delivered.
        </p>
      </div>

      {notice ? (
        <div role="status" className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-950">
          <CircleCheck className="size-5 shrink-0" aria-hidden />
          <p>
            {notice}
            {where && searchParams.notice !== "drafted" ? " The next email is below." : ""}
          </p>
        </div>
      ) : null}

      {!where || !current ? (
        <EmptyState icon={MailCheck} title={notice ? "All caught up: no more emails to review" : "No emails waiting for you"}>
          When the assistant writes a first email to a lead that is ready for outreach, it will wait here, together with the facts and
          sources it used. You can also ask for one from a lead&apos;s page.
        </EmptyState>
      ) : (
        <>
          <section aria-label="Progress" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm font-medium">
                Email <span className="tabular-nums">{where.position}</span> of <span className="tabular-nums">{where.total}</span>
              </p>
              <div className="flex gap-2">
                {where.previousId !== null ? (
                  <Link href={emailHref(where.previousId)} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
                    <ArrowLeft aria-hidden />
                    Previous
                  </Link>
                ) : null}
                {where.nextId !== null ? (
                  <Link href={emailHref(where.nextId)} className={cn(buttonVariants({ variant: "outline", size: "sm" }))}>
                    Skip to the next
                    <ArrowRight aria-hidden />
                  </Link>
                ) : null}
              </div>
            </div>
            <div
              role="progressbar"
              aria-label="Position in the emails waiting for review"
              aria-valuemin={1}
              aria-valuemax={where.total}
              aria-valuenow={where.position}
              aria-valuetext={`Email ${where.position} of ${where.total}`}
              className="h-2 overflow-hidden rounded-full bg-muted"
            >
              <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(where.position / where.total) * 100}%` }} />
            </div>
          </section>

          <ReviewCard key={current.id} item={current} flash={flash?.ref === current.id ? flash : null} />

          {where.total > 1 ? (
            <details className="rounded-xl border bg-card px-4 py-3 text-sm">
              <summary className="cursor-pointer font-medium">All {where.total} emails waiting</summary>
              <ol className="mt-3 space-y-1">
                {items.map((item, index) => (
                  <li key={item.id} className="flex flex-wrap items-center gap-2">
                    <span className="w-6 text-right tabular-nums text-muted-foreground">{index + 1}.</span>
                    {item.id === current.id ? (
                      <span className="font-medium" aria-current="true">
                        {item.company.name} (this one)
                      </span>
                    ) : (
                      <Link href={emailHref(item.id)} className="underline-offset-4 hover:text-primary hover:underline">
                        {item.company.name}
                      </Link>
                    )}
                    <FitBadge tier={item.tier} />
                    {item.status === "needs_human" ? <span className="text-xs text-amber-800">needs your fix</span> : null}
                  </li>
                ))}
              </ol>
            </details>
          ) : null}
        </>
      )}
    </>
  );
}

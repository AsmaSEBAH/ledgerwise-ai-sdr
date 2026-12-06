import type { Metadata } from "next";
import { CircleCheck, FlaskConical, MailCheck } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { readFlash } from "@/lib/flash";
import { listReviewItems } from "@/lib/write/queries";
import { ReviewCard } from "./review-card";

export const metadata: Metadata = { title: "Emails to review" };

const NOTICES: Record<string, string> = {
  sent: "Email approved and sent (demo mode: stored, never delivered). A conversation was started.",
  rejected: "Email rejected.",
  drafted: "The email is ready for your review below.",
};

export default async function ReviewPage(props: PageProps<"/review">) {
  const searchParams = await props.searchParams;
  const notice = typeof searchParams.notice === "string" ? NOTICES[searchParams.notice] : undefined;
  const [items, flash] = await Promise.all([listReviewItems(), readFlash("review")]);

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
          <p>{notice}</p>
        </div>
      ) : null}

      {items.length === 0 ? (
        <EmptyState icon={MailCheck} title="No emails waiting for you">
          When the assistant writes a first email to a lead that is ready for outreach, it will wait here, together with the facts and
          sources it used. You can also ask for one from a lead&apos;s page.
        </EmptyState>
      ) : (
        <div className="space-y-6">
          <p className="text-sm text-muted-foreground">
            {items.length} email{items.length === 1 ? "" : "s"} waiting.
          </p>
          {items.map((item) => (
            <ReviewCard key={item.id} item={item} flash={flash?.ref === item.id ? flash : null} />
          ))}
        </div>
      )}
    </>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { Bot, Building2, CalendarCheck, CircleAlert, CirclePause, CirclePlay, MailCheck, MessagesSquare, Sun, Target, type LucideIcon } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { dbSendStore } from "@/lib/email/db-store";
import { formatCallTime } from "@/lib/format";
import { leadCounts } from "@/lib/leads/queries";
import { todayCounts } from "@/lib/reply/queries";
import { cn } from "@/lib/utils";
import { setPausedAction } from "./settings/actions";

export const metadata: Metadata = { title: "Today" };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** One card: a number, one sentence about it, and ONE button. The button is always there, so every card leads somewhere. */
function ActionCard({ icon: Icon, label, count, text, href, buttonText, emptyText, urgent, extra }: {
  icon: LucideIcon;
  label: string;
  count: number;
  text: string;
  href: string;
  buttonText: string;
  emptyText: string;
  /** Needs a person today: amber when the number is above 0. */
  urgent?: boolean;
  extra?: string | null;
}) {
  const needsYou = Boolean(urgent) && count > 0;
  return (
    <Card className={cn("justify-between", needsYou && "border-amber-300 bg-amber-50/50")}>
      <CardHeader>
        <CardDescription className="flex items-center gap-2">
          <Icon className="size-4" aria-hidden />
          {label}
        </CardDescription>
        <CardTitle className="text-3xl tabular-nums">{count}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">{count > 0 ? text : emptyText}</p>
        {extra ? <p className="text-sm font-medium">{extra}</p> : null}
        <Link href={href} className={cn(buttonVariants({ variant: needsYou ? "default" : "outline" }))}>
          {buttonText}
        </Link>
      </CardContent>
    </Card>
  );
}

export default async function TodayPage() {
  const [counts, today, paused] = await Promise.all([leadCounts(), todayCounts(), dbSendStore.isPaused()]);
  const nothingYet = counts.all === 0 && today.emailsToReview === 0 && today.needYou === 0 && today.callsBooked === 0;

  // The one sentence that answers "what needs me now?"
  const todo = [
    today.emailsToReview > 0 ? plural(today.emailsToReview, "email to review", "emails to review") : null,
    today.needYou > 0 ? plural(today.needYou, "conversation that needs you", "conversations that need you") : null,
  ].filter((part): part is string => part !== null);
  const headline = todo.length > 0 ? `You have ${todo.join(" and ")}.` : "Nothing needs you right now.";

  return (
    <>
      <PageHeader title="Today" description="What needs your attention right now." />

      <p className="text-lg font-medium" aria-live="polite">
        {headline}
      </p>

      <Card className={cn(paused && "border-amber-300 bg-amber-50/50")}>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-3">
            <Bot className="size-5" aria-hidden />
            <CardTitle className="text-base">The assistant</CardTitle>
            {paused ? (
              <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900">
                Paused
              </Badge>
            ) : (
              <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-800">
                Working
              </Badge>
            )}
          </div>
          <CardDescription>
            {paused
              ? "It is paused: it sends nothing, and every new reply from a prospect waits for you."
              : "It answers the replies it can answer safely and hands everything else to you. Pause it to stop all sending right away."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {paused ? (
            <form action={setPausedAction.bind(null, false, "/")}>
              <SubmitButton pendingText="Working…">
                <CirclePlay aria-hidden />
                Resume the assistant
              </SubmitButton>
            </form>
          ) : (
            <form action={setPausedAction.bind(null, true, "/")}>
              <SubmitButton variant="outline" pendingText="Working…">
                <CirclePause aria-hidden />
                Pause the assistant
              </SubmitButton>
            </form>
          )}
        </CardContent>
      </Card>

      {nothingYet ? (
        <EmptyState icon={Sun} title="You're all caught up">
          Emails waiting for your approval and conversations that need a person will show up here first, so you always know what to do next.
        </EmptyState>
      ) : (
        <>
          <section aria-label="Needs you now" className="space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Needs you now</h2>
            <div className="grid gap-4 md:grid-cols-3">
              <ActionCard
                icon={MailCheck}
                label="Emails to review"
                count={today.emailsToReview}
                text="First emails written by the assistant. None goes out without your approval."
                href="/review"
                buttonText="Review emails"
                emptyText="No emails are waiting."
                urgent
              />
              <ActionCard
                icon={MessagesSquare}
                label="Conversations that need you"
                count={today.needYou}
                text="The assistant was not sure, so it sent nothing and is waiting for a person."
                href="/conversations?status=needs_you"
                buttonText="Open them"
                emptyText="Nothing needs you."
                urgent
              />
              <ActionCard
                icon={CalendarCheck}
                label="Upcoming calls"
                count={today.callsBooked}
                text="Intro calls with prospects, in New York time."
                href="/calls"
                buttonText="See the calls"
                emptyText="No upcoming calls yet."
                extra={today.nextCall ? `Next: ${formatCallTime(today.nextCall.startAt)} with ${today.nextCall.contactName} (${today.nextCall.companyName})` : null}
              />
            </div>
          </section>

          <section aria-label="Leads" className="space-y-3">
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Your leads</h2>
            <div className="grid gap-4 md:grid-cols-3">
              <ActionCard
                icon={Building2}
                label="Ready for outreach"
                count={counts.ready}
                text="Strong or Good fits with a named contact. The assistant writes a first email for each one."
                href="/leads"
                buttonText="See ready leads"
                emptyText="No leads are ready yet."
              />
              <ActionCard
                icon={Target}
                label="Fit the profile"
                count={counts.fits}
                text="US online brands of the right size: the ready ones plus the lower-priority fits."
                href="/leads?tab=lower"
                buttonText="See the lower-priority fits"
                emptyText="No companies fit yet."
              />
              <ActionCard
                icon={CircleAlert}
                label="Leads to check"
                count={counts.review}
                text="Fits where the assistant could not confirm a basic fact, such as their location. A quick look decides."
                href="/leads?tab=review"
                buttonText="Check them"
                emptyText="Nothing to check right now."
              />
            </div>
          </section>
        </>
      )}
    </>
  );
}

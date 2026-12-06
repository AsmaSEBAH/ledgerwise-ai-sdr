import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Building2, CalendarCheck, CircleAlert, MailCheck, MessagesSquare, Sun, Target } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { leadCounts } from "@/lib/leads/queries";
import { todayCounts } from "@/lib/reply/queries";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Today" };

function ActionCard({ icon: Icon, label, count, text, href, linkText, emptyText, urgent }: {
  icon: typeof Sun;
  label: string;
  count: number;
  text: string;
  href: string;
  linkText: string;
  emptyText: string;
  urgent?: boolean;
}) {
  return (
    <Card className={cn(urgent && count > 0 && "border-amber-300 bg-amber-50/50")}>
      <CardHeader>
        <CardDescription className="flex items-center gap-2">
          <Icon className="size-4" aria-hidden />
          {label}
        </CardDescription>
        <CardTitle className="text-3xl tabular-nums">{count}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        <p className="text-sm text-muted-foreground">{text}</p>
        {count > 0 ? (
          <Link href={href} className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline">
            {linkText}
            <ArrowRight className="size-4" aria-hidden />
          </Link>
        ) : (
          <p className="text-sm text-muted-foreground">{emptyText}</p>
        )}
      </CardContent>
    </Card>
  );
}

export default async function TodayPage() {
  const [counts, today] = await Promise.all([leadCounts(), todayCounts()]);
  const nothingYet = counts.all === 0 && today.emailsToReview === 0 && today.needYou === 0 && today.callsBooked === 0;

  return (
    <>
      <PageHeader title="Today" description="What needs your attention right now." />

      {nothingYet ? (
        <EmptyState icon={Sun} title="You're all caught up">
          Emails waiting for your approval and conversations that need a person will show up here first, so you always know what to do next.
        </EmptyState>
      ) : (
        <>
          <section aria-label="Needs you now" className="grid gap-4 md:grid-cols-3">
            <ActionCard
              icon={MailCheck}
              label="Emails to review"
              count={today.emailsToReview}
              text="First emails written by the assistant. None goes out without your approval."
              href="/review"
              linkText="Review them"
              emptyText="No emails are waiting."
            />
            <ActionCard
              icon={MessagesSquare}
              label="Conversations that need you"
              count={today.needYou}
              text="The assistant was not sure, so it sent nothing and is waiting for a person."
              href="/conversations"
              linkText="Open conversations"
              emptyText="Nothing needs you."
              urgent
            />
            <ActionCard
              icon={CalendarCheck}
              label="Calls booked"
              count={today.callsBooked}
              text="Upcoming intro calls with prospects (New York time)."
              href="/calls"
              linkText="See the calls"
              emptyText="No upcoming calls yet."
            />
          </section>

          <section aria-label="Leads" className="grid gap-4 md:grid-cols-3">
            <ActionCard
              icon={Building2}
              label="Ready for outreach"
              count={counts.ready}
              text="Strong or Good fits with a named contact. The assistant writes a first email for each one."
              href="/leads"
              linkText="See them"
              emptyText="No leads are ready yet."
            />
            <ActionCard
              icon={Target}
              label="Fit the profile"
              count={counts.fits}
              text="US online brands of the right size: the ready ones plus the lower-priority fits."
              href="/leads?tab=lower"
              linkText="See the lower-priority fits"
              emptyText="No companies fit yet."
            />
            <ActionCard
              icon={CircleAlert}
              label="Leads to check"
              count={counts.review}
              text="Fits where the assistant could not confirm a basic fact, such as their location. A quick look decides."
              href="/leads?tab=review"
              linkText="Check them"
              emptyText="Nothing to check right now."
            />
          </section>
        </>
      )}
    </>
  );
}

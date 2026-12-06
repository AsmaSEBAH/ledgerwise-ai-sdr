import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Building2, CircleAlert, Sun } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { leadCounts } from "@/lib/leads/queries";

export const metadata: Metadata = { title: "Today" };

export default async function TodayPage() {
  const counts = await leadCounts();

  return (
    <>
      <PageHeader title="Today" description="What needs your attention right now." />

      {counts.all === 0 ? (
        <EmptyState icon={Sun} title="You're all caught up">
          Emails waiting for your approval and conversations that need a person will show up here first, so you
          always know what to do next.
        </EmptyState>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          <Card>
            <CardHeader>
              <CardDescription className="flex items-center gap-2">
                <Building2 className="size-4" aria-hidden />
                Qualified leads
              </CardDescription>
              <CardTitle className="text-3xl tabular-nums">{counts.qualified}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">
                Strong or Good fit, with no requirement that failed.
              </p>
              <Link
                href="/leads"
                className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
              >
                See qualified leads
                <ArrowRight className="size-4" aria-hidden />
              </Link>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardDescription className="flex items-center gap-2">
                <CircleAlert className="size-4" aria-hidden />
                Leads to check
              </CardDescription>
              <CardTitle className="text-3xl tabular-nums">{counts.review}</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">
                Qualified companies where the assistant could not confirm a basic fact, such as their location. A quick look decides.
              </p>
              {counts.review > 0 ? (
                <Link
                  href="/leads?tab=review"
                  className="inline-flex items-center gap-1 text-sm font-medium text-primary underline-offset-4 hover:underline"
                >
                  Check them
                  <ArrowRight className="size-4" aria-hidden />
                </Link>
              ) : (
                <p className="text-sm text-muted-foreground">Nothing to check right now.</p>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </>
  );
}

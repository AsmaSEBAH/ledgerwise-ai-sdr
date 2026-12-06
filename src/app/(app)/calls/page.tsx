import type { Metadata } from "next";
import Link from "next/link";
import { CalendarCheck, ExternalLink } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatNewYork } from "@/lib/format";
import { listCalls, type CallRow } from "@/lib/reply/queries";

export const metadata: Metadata = { title: "Calls" };

function CallList({ calls }: { calls: CallRow[] }) {
  return (
    <ul className="divide-y">
      {calls.map((call) => (
        <li key={call.id} className="flex flex-wrap items-center justify-between gap-3 py-4 first:pt-0 last:pb-0">
          <div className="space-y-1">
            <p className="font-medium">{formatNewYork(call.startAt)}</p>
            <p className="text-sm text-muted-foreground">
              <Link href={`/leads/${call.companyId}`} className="font-medium text-foreground underline-offset-4 hover:underline">
                {call.companyName}
              </Link>{" "}
              · {call.contactName}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-sm">
            {call.status === "cancelled" ? (
              <Badge variant="outline" className="border-rose-200 bg-rose-50 text-rose-800">
                Cancelled
              </Badge>
            ) : null}
            {call.threadId ? (
              <Link href={`/conversations/${call.threadId}`} className="text-primary underline-offset-4 hover:underline">
                Open conversation
              </Link>
            ) : null}
            {call.meetingUrl ? (
              <a href={call.meetingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline">
                Booking link
                <ExternalLink className="size-3.5" aria-hidden />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            ) : null}
          </div>
        </li>
      ))}
    </ul>
  );
}

export default async function CallsPage() {
  const { upcoming, past } = await listCalls();

  return (
    <>
      <PageHeader title="Calls" description="Intro calls booked with prospects. Times are New York time (ET)." />

      {upcoming.length + past.length === 0 ? (
        <EmptyState icon={CalendarCheck} title="No calls booked yet">
          When a prospect agrees to a call, it will appear here with its date and time in New York time (ET). Invites go to the demo address, never to a real prospect.
        </EmptyState>
      ) : (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Upcoming ({upcoming.length})</CardTitle>
            </CardHeader>
            <CardContent>{upcoming.length > 0 ? <CallList calls={upcoming} /> : <p className="text-sm text-muted-foreground">No upcoming calls.</p>}</CardContent>
          </Card>
          {past.length > 0 ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Earlier ({past.length})</CardTitle>
              </CardHeader>
              <CardContent>
                <CallList calls={past} />
              </CardContent>
            </Card>
          ) : null}
        </div>
      )}
    </>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { MessagesSquare } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { StateBadge } from "@/components/conversations/state-badge";
import { formatNewYork } from "@/lib/format";
import { countByStatus, filterByStatus, readStatusFilter, STATUS_FILTERS, type StatusFilter } from "@/lib/reply/present";
import { listConversations } from "@/lib/reply/queries";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Conversations" };

const snippet = (text: string) => (text.length > 160 ? `${text.slice(0, 160).trimEnd()}…` : text);

const statusHref = (status: StatusFilter) => (status === "all" ? "/conversations" : `/conversations?status=${status}`);

export default async function ConversationsPage(props: PageProps<"/conversations">) {
  const searchParams = await props.searchParams;
  const status = readStatusFilter(searchParams.status);
  const all = await listConversations();
  const counts = countByStatus(all);
  const shown = filterByStatus(all, status);
  const current = STATUS_FILTERS.find((filter) => filter.key === status)!;

  return (
    <>
      <PageHeader
        title="Conversations"
        description="Replies from prospects and how the assistant answered. Anything it is unsure about waits here for you. You can take over any conversation."
      />

      {all.length === 0 ? (
        <EmptyState icon={MessagesSquare} title="No conversations yet">
          A conversation starts when you approve a first email. When a prospect replies, the assistant answers what it safely can and hands the rest to you.
        </EmptyState>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {counts.needs_you > 0
              ? `${counts.needs_you} conversation${counts.needs_you === 1 ? " needs" : "s need"} you.`
              : "Nothing needs you right now."}{" "}
            Newest first.
          </p>

          <nav aria-label="Filter conversations by status" className="flex w-fit max-w-full flex-wrap rounded-lg border bg-card p-1">
            {STATUS_FILTERS.map((filter) => (
              <Link
                key={filter.key}
                href={statusHref(filter.key)}
                aria-current={status === filter.key ? "page" : undefined}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                  status === filter.key ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground",
                  // A status with nothing in it is still clickable, but quieter.
                  counts[filter.key] === 0 && status !== filter.key && "opacity-60",
                )}
              >
                {filter.label} <span className="tabular-nums text-muted-foreground">({counts[filter.key]})</span>
              </Link>
            ))}
          </nav>

          {shown.length === 0 ? (
            <EmptyState icon={MessagesSquare} title={`No conversations: ${current.label.toLowerCase()}`}>
              Nothing has this status right now.{" "}
              <Link href="/conversations" className="font-medium text-primary underline-offset-4 hover:underline">
                Show all conversations
              </Link>
            </EmptyState>
          ) : (
            <ul className="space-y-3">
              {shown.map((item) => (
                <li key={item.id}>
                  <Link
                    href={`/conversations/${item.id}`}
                    className={cn(
                      "block rounded-xl border bg-card p-4 transition-colors hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-ring",
                      item.state.key === "needs_you" && "border-amber-300",
                    )}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-3">
                        <span className="font-medium">{item.companyName}</span>
                        <StateBadge state={item.state} />
                      </div>
                      {item.lastMessageAt ? <span className="text-xs text-muted-foreground">{formatNewYork(item.lastMessageAt)}</span> : null}
                    </div>
                    <p className="mt-1 text-sm text-muted-foreground">With {item.contactName}</p>
                    {item.state.key === "needs_you" && item.statusReason ? <p className="mt-2 text-sm text-amber-900">{item.statusReason}</p> : null}
                    {item.lastMessage ? (
                      <p className="mt-2 text-sm">
                        <span className="text-muted-foreground">
                          {item.lastMessage.direction === "inbound" ? (item.lastMessage.simulated ? "They replied (simulated): " : "They replied: ") : "We wrote: "}
                        </span>
                        {snippet(item.lastMessage.body)}
                      </p>
                    ) : (
                      <p className="mt-2 text-sm text-muted-foreground">No messages yet.</p>
                    )}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );
}

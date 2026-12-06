import type { Metadata } from "next";
import Link from "next/link";
import { MessagesSquare } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { StateBadge } from "@/components/conversations/state-badge";
import { formatNewYork } from "@/lib/format";
import { listConversations } from "@/lib/reply/queries";

export const metadata: Metadata = { title: "Conversations" };

const snippet = (text: string) => (text.length > 140 ? `${text.slice(0, 140).trimEnd()}…` : text);

export default async function ConversationsPage() {
  const conversations = await listConversations();
  const needYou = conversations.filter((item) => item.state.key === "needs_you").length;

  return (
    <>
      <PageHeader
        title="Conversations"
        description="Replies from prospects and how the assistant answered. Anything it is unsure about waits here for you. You can take over any conversation."
      />

      {conversations.length === 0 ? (
        <EmptyState icon={MessagesSquare} title="No conversations yet">
          A conversation starts when you approve a first email. When a prospect replies, the assistant answers what it safely can and hands the rest to you.
        </EmptyState>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            {needYou > 0 ? `${needYou} conversation${needYou === 1 ? " needs" : "s need"} you. They are listed first.` : "Nothing needs you right now."}
          </p>
          <ul className="space-y-3">
            {conversations.map((item) => (
              <li key={item.id}>
                <Link href={`/conversations/${item.id}`} className="block rounded-xl border bg-card p-4 transition-colors hover:bg-accent/40 focus-visible:outline-2 focus-visible:outline-ring">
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
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

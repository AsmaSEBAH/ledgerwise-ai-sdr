import type { Metadata } from "next";
import { MessagesSquare } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Conversations" };

export default function ConversationsPage() {
  return (
    <>
      <PageHeader
        title="Conversations"
        description="Replies from prospects and how the assistant answered. You can take over any conversation."
      />
      <EmptyState icon={MessagesSquare} title="No conversations yet">
        When a prospect replies, the conversation will appear here. Anything the assistant is unsure
        about is handed to you instead of being answered.
      </EmptyState>
    </>
  );
}

import type { Metadata } from "next";
import { Sun } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Today" };

export default function TodayPage() {
  return (
    <>
      <PageHeader title="Today" description="What needs your attention right now." />
      <EmptyState icon={Sun} title="You're all caught up">
        Emails waiting for your approval and conversations that need a person will show up here
        first, so you always know what to do next.
      </EmptyState>
    </>
  );
}

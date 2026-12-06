import type { Metadata } from "next";
import { CalendarCheck } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Calls" };

export default function CallsPage() {
  return (
    <>
      <PageHeader title="Calls" description="Intro calls booked with prospects." />
      <EmptyState icon={CalendarCheck} title="No calls booked yet">
        When a prospect agrees to a call, it will appear here with its date and time in New York time
        (ET).
      </EmptyState>
    </>
  );
}

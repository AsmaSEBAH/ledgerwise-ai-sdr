import type { Metadata } from "next";
import { MailCheck } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Emails to review" };

export default function ReviewPage() {
  return (
    <>
      <PageHeader
        title="Emails to review"
        description="First emails written by the assistant. Read, edit, then approve or reject. No first email goes out without your approval."
      />
      <EmptyState icon={MailCheck} title="No emails waiting for you">
        When the assistant writes a first email to a lead, it will wait here, together with the facts
        and sources it used.
      </EmptyState>
    </>
  );
}

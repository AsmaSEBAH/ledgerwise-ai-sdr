import type { Metadata } from "next";
import { Building2 } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Leads" };

export default function LeadsPage() {
  return (
    <>
      <PageHeader
        title="Leads"
        description="Online brands the assistant has researched, each with a fit score and the facts behind it."
      />
      <EmptyState icon={Building2} title="No leads yet">
        Researched companies will appear here with their fit score, the reasons for that score and a
        link to every source.
      </EmptyState>
    </>
  );
}

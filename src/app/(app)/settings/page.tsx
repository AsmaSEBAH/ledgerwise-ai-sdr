import type { Metadata } from "next";
import { Settings } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="Control how the assistant works for your team." />
      <EmptyState icon={Settings} title="Nothing to set up yet">
        This is where you will be able to pause the assistant. While it is paused, it sends nothing
        and answers no one.
      </EmptyState>
    </>
  );
}

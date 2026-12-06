import Link from "next/link";
import { Building2 } from "lucide-react";
import { EmptyState } from "@/components/empty-state";

export default function LeadNotFound() {
  return (
    <EmptyState icon={Building2} title="This lead does not exist">
      It may have been removed, or its research is not finished yet.{" "}
      <Link href="/leads" className="font-medium text-primary underline-offset-4 hover:underline">
        Back to all leads
      </Link>
    </EmptyState>
  );
}

"use client";

import { useFormStatus } from "react-dom";
import { PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { writeEmailAction } from "./actions";

function SubmitButton({ label }: { label: string }) {
  const { pending } = useFormStatus();
  return (
    <>
      <Button type="submit" disabled={pending}>
        <PenLine aria-hidden />
        {pending ? "Writing…" : label}
      </Button>
      {pending ? <p className="text-sm text-muted-foreground">The assistant is writing. This takes about 10 seconds.</p> : null}
    </>
  );
}

export function WriteEmailButton({ companyId, label }: { companyId: number; label: string }) {
  return (
    <form action={writeEmailAction.bind(null, companyId)} className="space-y-2">
      <SubmitButton label={label} />
    </form>
  );
}

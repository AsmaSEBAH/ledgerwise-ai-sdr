import { cn } from "@/lib/utils";

/** The small green "L" square used as the Ledgerwise logo. */
export function BrandMark({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary font-semibold text-primary-foreground",
        className,
      )}
    >
      L
    </span>
  );
}

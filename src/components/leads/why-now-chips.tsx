import { Badge } from "@/components/ui/badge";

/** "Why now" signals (Hiring, Raised money, New channel) as small neutral chips. */
export function WhyNowChips({ chips, emptyText = "—" }: { chips: string[]; emptyText?: string }) {
  if (chips.length === 0) return <span className="text-sm text-muted-foreground">{emptyText}</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {chips.map((chip) => (
        <Badge key={chip} variant="secondary">
          {chip}
        </Badge>
      ))}
    </div>
  );
}

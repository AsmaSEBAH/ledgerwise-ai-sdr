import { CircleAlert } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { TIER_STYLES, tierLabel } from "@/lib/leads/present";
import type { Tier } from "@/lib/qualify/score";
import { cn } from "@/lib/utils";

/** The fit tier as a colored badge with its text (never color alone). */
export function FitBadge({ tier, className }: { tier: Tier; className?: string }) {
  return (
    <Badge variant="outline" className={cn(TIER_STYLES[tier], className)}>
      {tierLabel(tier)}
    </Badge>
  );
}

/** One amber badge per unconfirmed gate, for example "Check location". */
export function CheckBadges({ checks }: { checks: string[] }) {
  if (checks.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {checks.map((text) => (
        <Badge key={text} variant="outline" className="border-amber-300 bg-amber-50 text-amber-900">
          <CircleAlert aria-hidden data-icon="inline-start" />
          {text}
        </Badge>
      ))}
    </div>
  );
}

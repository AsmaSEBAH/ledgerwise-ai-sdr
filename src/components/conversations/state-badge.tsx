import { Badge } from "@/components/ui/badge";
import type { ConversationState } from "@/lib/reply/present";

/** The conversation's status as a colored badge with its text (never color alone). */
export function StateBadge({ state }: { state: ConversationState }) {
  return (
    <Badge variant="outline" className={state.style} title={state.hint}>
      {state.label}
    </Badge>
  );
}

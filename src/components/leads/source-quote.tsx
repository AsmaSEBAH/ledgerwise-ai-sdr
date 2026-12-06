import { ExternalLink, ShieldCheck } from "lucide-react";
import type { EvidenceItem } from "@/lib/leads/queries";
import { formatDay } from "@/lib/format";
import { siteName } from "@/lib/leads/present";

/**
 * One source: the exact words from the page, and a link to it. Only verified evidence ever
 * reaches this component (the queries filter it). The Shopify check has no quote from a page,
 * so it says plainly that it was checked automatically.
 */
export function SourceQuote({ item }: { item: EvidenceItem }) {
  const automatic = item.category === "platform";
  return (
    <figure className="rounded-lg border-l-2 border-primary/40 bg-muted/40 px-3 py-2 text-sm">
      {automatic ? (
        <p className="flex items-center gap-1.5 text-muted-foreground">
          <ShieldCheck className="size-4 shrink-0 text-primary" aria-hidden />
          Checked automatically: {item.quote}
        </p>
      ) : (
        <blockquote className="whitespace-pre-line text-foreground/90">“{item.quote}”</blockquote>
      )}
      <figcaption className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        <a
          href={item.sourceUrl}
          target="_blank"
          rel="noopener noreferrer nofollow"
          className="inline-flex items-center gap-1 font-medium text-primary underline-offset-4 hover:underline"
        >
          {item.sourceTitle?.trim() || siteName(item.sourceUrl)}
          <ExternalLink className="size-3" aria-hidden />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
        <span>{siteName(item.sourceUrl)}</span>
        {item.publishedAt ? <span>· published {formatDay(item.publishedAt)}</span> : null}
      </figcaption>
    </figure>
  );
}

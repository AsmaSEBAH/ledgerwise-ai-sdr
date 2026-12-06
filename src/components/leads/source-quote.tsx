import { CalendarDays, ExternalLink, MailX, ShieldCheck, TriangleAlert } from "lucide-react";
import type { EvidenceItem } from "@/lib/leads/queries";
import { siteName, sourceDateLabel, timeWordsNote } from "@/lib/leads/present";
import { cn } from "@/lib/utils";

/**
 * One source: the exact words from the page, a link to it, and ALWAYS its date (a fact is only as
 * current as its source). Only verified evidence ever reaches this component (the queries filter
 * it). The Shopify check has no quote from a page, so it says plainly that it was checked automatically.
 */
export function SourceQuote({ item }: { item: EvidenceItem }) {
  const automatic = item.category === "platform";
  const date = sourceDateLabel(item, automatic);
  const warning = automatic ? null : timeWordsNote(item, date.dated);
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
      <figcaption className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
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
        {/* The date is always shown; a source without a date says so in amber, so it is not mistaken for a fresh one. */}
        <span className={cn("inline-flex items-center gap-1", !date.dated && "font-medium text-amber-800")}>
          <CalendarDays className="size-3" aria-hidden />
          {date.text}
        </span>
      </figcaption>
      {warning ? (
        <p className="mt-1 flex items-start gap-1.5 text-xs text-amber-900">
          <TriangleAlert className="mt-0.5 size-3 shrink-0" aria-hidden />
          {warning}
        </p>
      ) : null}
      {item.notForEmails ? (
        <p className="mt-1 flex items-start gap-1.5 text-xs text-amber-900">
          <MailX className="mt-0.5 size-3 shrink-0" aria-hidden />
          Not used in emails: {item.notForEmails}.
        </p>
      ) : null}
    </figure>
  );
}

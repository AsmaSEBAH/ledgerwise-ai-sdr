import type { Metadata } from "next";
import Link from "next/link";
import { Building2, CircleAlert, Search } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { CheckBadges, FitBadge } from "@/components/leads/fit-badge";
import { ScoreGuide } from "@/components/leads/score-guide";
import { WhyNowChips } from "@/components/leads/why-now-chips";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { LEAD_TABS, readTab, type LeadTab } from "@/lib/leads/definitions";
import { leadCounts, listLeads } from "@/lib/leads/queries";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Leads" };

const EMPTY_BODY: Record<LeadTab, string> = {
  ready: "Companies rated Strong fit or Good fit, with a named decision maker to write to, will appear here. If their location or online store is not confirmed yet, they carry a \"Check\" badge.",
  lower: "Companies that match the profile but are not ready for outreach (a lower score, or no decision maker named yet) will appear here.",
  review: "Companies that match the profile but whose location or online store could not be confirmed are listed here, so a person can check them.",
  not_a_fit: "Companies that are too big or too small, outside the US, not selling online or a very low score will appear here, with the reason.",
  all: "Researched companies will appear here with their fit score, the reasons for that score and a link to every source.",
};

function tabHref(tab: LeadTab, query: string): string {
  const params = new URLSearchParams();
  if (tab !== "ready") params.set("tab", tab);
  if (query) params.set("q", query);
  const text = params.toString();
  return text ? `/leads?${text}` : "/leads";
}

export default async function LeadsPage(props: PageProps<"/leads">) {
  const searchParams = await props.searchParams;
  const tab = readTab(searchParams.tab);
  const query = typeof searchParams.q === "string" ? searchParams.q.slice(0, 100) : "";
  const [leads, counts] = await Promise.all([listLeads({ tab, query }), leadCounts()]);
  const current = LEAD_TABS.find((item) => item.tab === tab)!;

  return (
    <>
      <PageHeader
        title="Leads"
        description="Online brands the assistant has researched, each with a fit score and the facts behind it."
      />

      <p className="text-sm" aria-label="Lead totals">
        <span className="font-semibold tabular-nums">{counts.fits}</span> {counts.fits === 1 ? "company fits" : "companies fit"} the profile
        <span className="mx-2 text-muted-foreground" aria-hidden>
          ·
        </span>
        <span className="font-semibold tabular-nums">{counts.ready}</span> ready for outreach
      </p>

      <ScoreGuide />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <nav aria-label="Filter leads" className="flex w-fit flex-wrap rounded-lg border bg-card p-1">
          {LEAD_TABS.map(({ tab: value, label }) => (
            <Link
              key={value}
              href={tabHref(value, query)}
              aria-current={tab === value ? "page" : undefined}
              className={cn(
                "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                tab === value ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {label} <span className="tabular-nums text-muted-foreground">({counts[value]})</span>
            </Link>
          ))}
        </nav>

        <form action="/leads" method="get" role="search" className="flex gap-2">
          {tab !== "ready" ? <input type="hidden" name="tab" value={tab} /> : null}
          <Input
            name="q"
            defaultValue={query}
            placeholder="Search by name or website"
            aria-label="Search leads by name or website"
            className="w-full sm:w-64"
          />
          <Button type="submit" variant="outline">
            <Search aria-hidden />
            Search
          </Button>
        </form>
      </div>

      <p className="text-sm text-muted-foreground">{current.line}</p>

      {query ? (
        <p className="text-sm text-muted-foreground">
          {leads.length} result{leads.length === 1 ? "" : "s"} for “{query}”.{" "}
          <Link href={tabHref(tab, "")} className="font-medium text-primary underline-offset-4 hover:underline">
            Clear search
          </Link>
        </p>
      ) : null}

      {leads.length === 0 ? (
        query ? (
          <EmptyState icon={Search} title="No matching leads">
            No company name or website in this list contains “{query}”.
          </EmptyState>
        ) : (
          <EmptyState icon={tab === "review" ? CircleAlert : Building2} title={current.emptyTitle}>
            {EMPTY_BODY[tab]}
          </EmptyState>
        )
      ) : (
        <div className="rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Company</TableHead>
                <TableHead>Fit</TableHead>
                <TableHead className="hidden md:table-cell">Why now</TableHead>
                <TableHead className="hidden md:table-cell">Contact</TableHead>
                <TableHead className="hidden pr-4 md:table-cell">Check</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {leads.map((lead) => (
                <TableRow key={lead.id}>
                  <TableCell className="pl-4">
                    <Link
                      href={`/leads/${lead.id}`}
                      className="font-medium text-foreground underline-offset-4 hover:text-primary hover:underline"
                    >
                      {lead.name}
                    </Link>
                    <div className="text-xs text-muted-foreground">{lead.domain}</div>
                    {lead.tier === "not_a_fit" ? <div className="mt-1 max-w-sm whitespace-normal text-xs text-muted-foreground">{lead.summary}</div> : null}
                    {/* On a phone the table is too narrow for five columns, so the contact, the reasons to write now and
                        the checks sit under the company name instead (the same words, in the same order). */}
                    <div className="mt-2 space-y-1.5 whitespace-normal md:hidden">
                      <div className="text-xs text-muted-foreground">
                        {lead.contact ? `${lead.contact.name}, ${lead.contact.role}` : "No contact found yet"}
                      </div>
                      {lead.whyNow.length > 0 ? <WhyNowChips chips={lead.whyNow} /> : null}
                      <CheckBadges checks={lead.tier === "not_a_fit" ? [] : lead.checks} />
                    </div>
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <FitBadge tier={lead.tier} />
                      <span className="text-sm tabular-nums text-muted-foreground">{lead.score}/100</span>
                    </div>
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    <WhyNowChips chips={lead.whyNow} />
                  </TableCell>
                  <TableCell className="hidden md:table-cell">
                    {lead.contact ? (
                      <div>
                        <div className="text-sm">{lead.contact.name}</div>
                        <div className="text-xs text-muted-foreground">{lead.contact.role}</div>
                      </div>
                    ) : (
                      <span className="text-sm text-muted-foreground">Not found yet</span>
                    )}
                  </TableCell>
                  <TableCell className="hidden pr-4 md:table-cell">
                    {/* A lead that is already Not a fit needs no check. */}
                    <CheckBadges checks={lead.tier === "not_a_fit" ? [] : lead.checks} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </>
  );
}

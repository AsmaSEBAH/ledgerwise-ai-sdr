import type { Metadata } from "next";
import Link from "next/link";
import { Building2, CircleAlert, Search } from "lucide-react";
import { EmptyState } from "@/components/empty-state";
import { CheckBadges, FitBadge } from "@/components/leads/fit-badge";
import { WhyNowChips } from "@/components/leads/why-now-chips";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { leadCounts, listLeads, type LeadTab } from "@/lib/leads/queries";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Leads" };

const TABS: { tab: LeadTab; label: string }[] = [
  { tab: "qualified", label: "Qualified" },
  { tab: "review", label: "To check" },
  { tab: "all", label: "All" },
];

const EMPTY_TEXT: Record<LeadTab, { title: string; body: string }> = {
  qualified: {
    title: "No qualified leads yet",
    body: "Companies rated Strong fit or Good fit will appear here. If their location or online store is not confirmed yet, they carry a \"Check\" badge.",
  },
  review: {
    title: "Nothing to check",
    body: "Qualified companies whose location or online store the assistant could not confirm are listed here, so a person can check them.",
  },
  all: {
    title: "No leads yet",
    body: "Researched companies will appear here with their fit score, the reasons for that score and a link to every source.",
  },
};

function readTab(value: string | string[] | undefined): LeadTab {
  return value === "review" || value === "all" ? value : "qualified";
}

function tabHref(tab: LeadTab, query: string): string {
  const params = new URLSearchParams();
  if (tab !== "qualified") params.set("tab", tab);
  if (query) params.set("q", query);
  const text = params.toString();
  return text ? `/leads?${text}` : "/leads";
}

export default async function LeadsPage(props: PageProps<"/leads">) {
  const searchParams = await props.searchParams;
  const tab = readTab(searchParams.tab);
  const query = typeof searchParams.q === "string" ? searchParams.q.slice(0, 100) : "";
  const [leads, counts] = await Promise.all([listLeads({ tab, query }), leadCounts()]);

  return (
    <>
      <PageHeader
        title="Leads"
        description="Online brands the assistant has researched, each with a fit score and the facts behind it."
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <nav aria-label="Filter leads" className="inline-flex w-fit rounded-lg border bg-card p-1">
          {TABS.map(({ tab: value, label }) => (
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
          {tab !== "qualified" ? <input type="hidden" name="tab" value={tab} /> : null}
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
          <EmptyState icon={tab === "review" ? CircleAlert : Building2} title={EMPTY_TEXT[tab].title}>
            {EMPTY_TEXT[tab].body}
          </EmptyState>
        )
      ) : (
        <div className="rounded-xl border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-4">Company</TableHead>
                <TableHead>Fit</TableHead>
                <TableHead>Why now</TableHead>
                <TableHead>Contact</TableHead>
                <TableHead className="pr-4">Check</TableHead>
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
                  </TableCell>
                  <TableCell>
                    <div className="flex items-center gap-2">
                      <FitBadge tier={lead.tier} />
                      <span className="text-sm tabular-nums text-muted-foreground">{lead.score}/100</span>
                    </div>
                  </TableCell>
                  <TableCell>
                    <WhyNowChips chips={lead.whyNow} />
                  </TableCell>
                  <TableCell>
                    {lead.contact ? (
                      <div>
                        <div className="text-sm">{lead.contact.name}</div>
                        <div className="text-xs text-muted-foreground">{lead.contact.role}</div>
                      </div>
                    ) : (
                      <span className="text-sm text-muted-foreground">Not found yet</span>
                    )}
                  </TableCell>
                  <TableCell className="pr-4">
                    <CheckBadges checks={lead.checks} />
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

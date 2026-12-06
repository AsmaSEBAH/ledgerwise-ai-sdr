import type { Metadata } from "next";
import { CirclePause, CirclePlay, FlaskConical } from "lucide-react";
import { PageHeader } from "@/components/page-header";
import { SubmitButton } from "@/components/submit-button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { requireSession } from "@/lib/auth/session";
import { dbSendStore } from "@/lib/email/db-store";
import { loadKb } from "@/lib/kb";
import { kbForSettings } from "@/lib/kb/present";
import { ASSISTANT_RULES, DEMO_NOTE } from "@/lib/rules";
import { getUsage, type Usage } from "@/lib/usage/queries";
import { formatTokens, formatUsd, TAVILY_FREE_CREDITS } from "@/lib/usage/summary";
import { setPausedAction } from "./actions";

export const metadata: Metadata = { title: "Settings" };

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="rounded-lg border bg-background p-4">
      <p className="text-sm text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">{value}</p>
      <p className="mt-1 text-xs text-muted-foreground">{note}</p>
    </div>
  );
}

function UsageCard({ usage }: { usage: Usage | null }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Usage and cost{usage ? `: ${usage.monthLabel}` : ""}</CardTitle>
        <CardDescription>What the assistant used so far this month (New York time).</CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {!usage ? (
          <p className="text-sm text-muted-foreground">The usage numbers could not be loaded right now. Please try again in a minute.</p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <Stat
                label="AI calls"
                value={usage.calls.toLocaleString("en-US")}
                note={usage.failed > 0 ? `${usage.failed.toLocaleString("en-US")} got no answer from a busy service, and cost nothing.` : "Every call was answered."}
              />
              <Stat
                label="Text the AI read and wrote"
                value={formatTokens(usage.inputTokens + usage.outputTokens)}
                note={`${formatTokens(usage.inputTokens)} read, ${formatTokens(usage.outputTokens)} written (counted in tokens, about ¾ of a word each).`}
              />
              <Stat
                label="Web research credits"
                value={usage.tavilyCredits.toLocaleString("en-US")}
                note={`of ${TAVILY_FREE_CREDITS.toLocaleString("en-US")} free this month: ${usage.tavilySearches} searches, ${usage.tavilyPagesRead} pages read.`}
              />
              <Stat
                label="Estimated cost"
                value={formatUsd(usage.costUsd)}
                note="Worked out at each service's paid price list. We run on free plans, so this is what the same work would cost, not a bill."
              />
            </div>

            {usage.unpricedCalls > 0 ? (
              <p className="text-xs text-muted-foreground">
                {usage.unpricedCalls} answered call{usage.unpricedCalls === 1 ? "" : "s"} used a service with no price on file, so they are not in the estimate.
              </p>
            ) : null}

            {usage.byModel.length > 0 ? (
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <caption className="sr-only">AI usage this month, by service</caption>
                  <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-3 py-2 font-medium">
                        AI service
                      </th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">
                        Calls
                      </th>
                      <th scope="col" className="hidden px-3 py-2 text-right font-medium sm:table-cell">
                        No answer
                      </th>
                      <th scope="col" className="hidden px-3 py-2 text-right font-medium sm:table-cell">
                        Text (read + written)
                      </th>
                      <th scope="col" className="px-3 py-2 text-right font-medium">
                        Estimated cost
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {usage.byModel.map((row) => (
                      <tr key={row.model}>
                        <th scope="row" className="px-3 py-2 text-left font-medium">
                          {row.model}
                        </th>
                        <td className="px-3 py-2 text-right tabular-nums">{row.calls}</td>
                        <td className="hidden px-3 py-2 text-right tabular-nums sm:table-cell">{row.failed}</td>
                        <td className="hidden px-3 py-2 text-right tabular-nums sm:table-cell">
                          {formatTokens(row.inputTokens)} + {formatTokens(row.outputTokens)}
                        </td>
                        <td className="px-3 py-2 text-right tabular-nums">{formatUsd(row.costUsd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}

export default async function SettingsPage() {
  await requireSession();
  const [paused, usage] = await Promise.all([dbSendStore.isPaused(), getUsage().catch(() => null)]);
  const knowledge = kbForSettings(loadKb());

  return (
    <>
      <PageHeader title="Settings" description="How the assistant works for your team: when it is on, the rules it follows, what it knows, and what it uses." />

      <div className="max-w-3xl space-y-6">
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center gap-3">
              <CardTitle>The assistant</CardTitle>
              {paused ? (
                <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900">
                  Paused
                </Badge>
              ) : (
                <Badge variant="outline" className="border-emerald-200 bg-emerald-50 text-emerald-800">
                  Working
                </Badge>
              )}
            </div>
            <CardDescription>
              {paused
                ? "The assistant is paused. It sends nothing, and every new reply from a prospect waits for you under Conversations."
                : "The assistant answers prospects' replies that it can answer safely, and hands everything else to you. Pause it to stop all sending right away."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {paused ? (
              <form action={setPausedAction.bind(null, false, "/settings")}>
                <SubmitButton pendingText="Working…">
                  <CirclePlay aria-hidden />
                  Resume the assistant
                </SubmitButton>
              </form>
            ) : (
              <form action={setPausedAction.bind(null, true, "/settings")}>
                <SubmitButton variant="outline" pendingText="Working…">
                  <CirclePause aria-hidden />
                  Pause the assistant
                </SubmitButton>
              </form>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Rules the assistant always follows</CardTitle>
            <CardDescription>These are enforced by the app itself, not only by instructions to the AI, so they hold even when the AI makes a mistake.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-5">
            <ol className="space-y-4">
              {ASSISTANT_RULES.map((rule, index) => (
                <li key={rule.title} className="flex gap-3">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-accent text-xs font-semibold text-accent-foreground" aria-hidden>
                    {index + 1}
                  </span>
                  <div className="space-y-1">
                    <h3 className="font-medium">{rule.title}</h3>
                    <p className="text-sm text-muted-foreground">
                      <span className="font-medium text-foreground">How it is enforced: </span>
                      {rule.how}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
            <p role="note" className="flex items-start gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-950">
              <FlaskConical className="mt-0.5 size-4 shrink-0" aria-hidden />
              {DEMO_NOTE}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>What the assistant knows about Ledgerwise</CardTitle>
            <CardDescription>
              It answers only from these approved facts and never invents anything about Ledgerwise. If a question is not covered here, it hands the conversation to you.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            {knowledge.toBeConfirmed > 0 ? (
              <p role="note" className="rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-950">
                {knowledge.toBeConfirmed} of these facts are assumptions made for this demo. They are marked “to be confirmed by Ledgerwise” and should be checked before real use.
              </p>
            ) : null}
            {knowledge.groups.map((group) => (
              <section key={group.title} className="space-y-2" aria-label={group.title}>
                <h3 className="text-sm font-semibold">{group.title}</h3>
                <ul className="space-y-2 text-sm">
                  {group.facts.map((fact) => (
                    <li key={fact.text} className="flex flex-wrap items-start gap-x-2 gap-y-1">
                      <span className="mt-2 size-1.5 shrink-0 rounded-full bg-primary/60" aria-hidden />
                      <span className="min-w-[12rem] flex-1">{fact.text}</span>
                      {fact.toBeConfirmed ? (
                        <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900">
                          To be confirmed by Ledgerwise
                        </Badge>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {knowledge.handoffTopics ? (
              <section className="space-y-2" aria-label="Always handed to a person">
                <h3 className="text-sm font-semibold">Always handed to a person</h3>
                <p className="text-sm text-muted-foreground">{knowledge.handoffTopics}</p>
              </section>
            ) : null}
          </CardContent>
        </Card>

        <UsageCard usage={usage} />
      </div>
    </>
  );
}

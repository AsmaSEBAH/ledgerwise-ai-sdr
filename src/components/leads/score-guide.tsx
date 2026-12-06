import { scoreGuide, type GuideRow } from "@/lib/leads/score-guide";

function Rows({ rows }: { rows: GuideRow[] }) {
  return (
    <ul className="divide-y rounded-lg border bg-background">
      {rows.map((item) => (
        <li key={item.label} className="flex items-start justify-between gap-4 px-3 py-2">
          <div>
            <p className="font-medium">{item.label}</p>
            <p className="text-muted-foreground">{item.text}</p>
          </div>
          <span className="shrink-0 font-medium tabular-nums">{item.points} points</span>
        </li>
      ))}
    </ul>
  );
}

/** "How scores work": the criteria, their points and the rules, in plain English. Open or closed by a click, no script needed. */
export function ScoreGuide() {
  const guide = scoreGuide();
  return (
    <details className="rounded-xl border bg-card px-4 py-3 text-sm">
      <summary className="cursor-pointer font-medium">How scores work</summary>
      <div className="mt-4 space-y-5">
        <p className="max-w-3xl text-muted-foreground">
          Each company gets a score out of {guide.maxScore}. Every point comes from a fact the assistant found, with its source. Open a lead to see which facts
          earned which points.
        </p>

        <section className="space-y-2" aria-label="Requirements">
          <h3 className="font-semibold">Requirements (no points, but failing one means Not a fit)</h3>
          <ul className="divide-y rounded-lg border bg-background">
            {guide.requirements.map((item) => (
              <li key={item.label} className="px-3 py-2">
                <p className="font-medium">{item.label}</p>
                <p className="text-muted-foreground">{item.text}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="space-y-2" aria-label="Points">
          <h3 className="font-semibold">Points</h3>
          <Rows rows={guide.basics} />
        </section>

        <section className="space-y-2" aria-label="Reasons to write now">
          <h3 className="font-semibold">Reasons to write now (together at most {guide.whyNowCap} points)</h3>
          <Rows rows={guide.whyNow} />
        </section>

        <section className="space-y-2" aria-label="Fit levels">
          <h3 className="font-semibold">What the score means</h3>
          <ul className="divide-y rounded-lg border bg-background">
            {guide.tiers.map((tier) => (
              <li key={tier.label} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-3 py-2">
                <span>
                  <span className="font-medium">{tier.label}</span> <span className="text-muted-foreground">({tier.range})</span>
                </span>
                <span className="text-muted-foreground">{tier.text}</span>
              </li>
            ))}
          </ul>
        </section>

        <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
          {guide.notes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      </div>
    </details>
  );
}

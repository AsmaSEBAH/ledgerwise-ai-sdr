// "Write, check, and try once more": the retry rule for drafts. Pure, so it is tested with a fake
// writer. Rule: a draft that fails any check is regenerated ONCE with the reason; if it still
// fails, a person decides (the email gets the status needs_human).
import type { CheckResult } from "@/lib/db/schema";
import { cleanParts, composeEmailBody, partsText, type EmailParts } from "./compose";
import { failedChecks, problemsText, validateFirstEmail, type DraftContext } from "./validators";

/**
 * What the model returns: the subject, the opening and the offer, and the facts the opening uses.
 * The general sentence between them is picked by code from an approved list (general.ts).
 */
export type ModelDraft = Omit<EmailParts, "general"> & { subject: string; evidenceIds: number[] };

export type ProducedDraft = {
  subject: string;
  /** The final email: greeting, text, signature and stop line. */
  body: string;
  evidenceIds: number[];
  checks: CheckResult[];
  /** true when every check passed. */
  ok: boolean;
  attempts: number;
};

export async function produceDraft(args: {
  /** Asks the model for a draft. `problems` is why the last attempt was refused (null the first time). */
  write: (problems: string | null) => Promise<ModelDraft>;
  /** The name for the greeting ("Jane", "Dr. Li"), or null for "Hi there". */
  greeting: string | null;
  /** The approved general sentence (general.ts), placed between the opening and the offer. */
  general: string;
  context: Omit<DraftContext, "checkNumbers" | "modelText" | "parts" | "approvedGeneral">;
}): Promise<ProducedDraft> {
  let problems: string | null = null;
  let last: ProducedDraft | undefined;

  for (let attempt = 1; attempt <= 2; attempt++) {
    const written = await args.write(problems);
    const parts = cleanParts({ opening: written.opening, general: args.general, offer: written.offer });
    const text = partsText(parts);
    const body = composeEmailBody(args.greeting, text);
    const subject = written.subject.replace(/\s+/g, " ").trim();
    const evidenceIds = [...new Set(written.evidenceIds)];
    const checks = validateFirstEmail(
      { subject, body, evidenceIds },
      { ...args.context, checkNumbers: true, modelText: text, parts, approvedGeneral: args.general },
    );
    last = { subject, body, evidenceIds, checks, ok: failedChecks(checks).length === 0, attempts: attempt };
    if (last.ok) return last;
    problems = problemsText(checks);
  }
  return last!;
}

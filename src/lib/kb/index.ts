import "server-only";
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseKb, type Kb } from "./parse";

// The knowledge base is the Markdown file Ledgerwise approved, read as it is. next.config.ts tells
// Next.js to ship that file with the server code (outputFileTracingIncludes), so it is also there
// on Vercel.
const KB_PATH = path.join(process.cwd(), "docs", "ledgerwise-kb.md");

let cached: Kb | undefined;

export function loadKb(): Kb {
  cached ??= parseKb(readFileSync(KB_PATH, "utf8"));
  if (cached.facts.length === 0) throw new Error("The Ledgerwise knowledge base has no facts: check docs/ledgerwise-kb.md.");
  return cached;
}

export type { Kb, KbFact } from "./parse";

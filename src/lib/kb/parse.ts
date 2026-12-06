// Reads docs/ledgerwise-kb.md, the ONLY source of facts about Ledgerwise. Pure: no files, no database.
//
// Every fact line looks like "- K7. The next step is a 30-minute intro call ...". The letter says
// what kind of fact it is (S = sender, K = about Ledgerwise and the next step, O = objection), and
// the whole id (K7) is what a reply cites. A fact marked "(placeholder)" is a demo assumption.

export type KbFact = {
  id: string;
  text: string;
  /** A demo assumption that Ledgerwise must confirm before going live. */
  placeholder: boolean;
  /** The "##" heading the fact sits under ("About Ledgerwise"), or "" before the first heading. The Settings page groups by it. */
  section: string;
};

export type Kb = {
  facts: KbFact[];
  /** The "Always hand to a human" section, as written. */
  handoffTopics: string;
  /** The whole file, as written: this is what the models read. */
  raw: string;
};

const FACT_LINE = /^-\s+([A-Z]\d+)\.\s+(.+)$/;
const HEADING = /^##\s+(.+?)\s*$/;

export function parseKb(markdown: string): Kb {
  const facts: KbFact[] = [];
  let section = "";
  for (const line of markdown.split(/\r?\n/)) {
    const heading = HEADING.exec(line.trim());
    if (heading) {
      section = heading[1];
      continue;
    }
    const match = FACT_LINE.exec(line.trim());
    if (!match) continue;
    const text = match[2].trim();
    facts.push({ id: match[1], text, placeholder: /\(placeholder\)/i.test(text), section });
  }

  const handoff = /^##\s+Always hand to a human\s*$([\s\S]*?)(?=^##\s|(?![\s\S]))/im.exec(markdown);
  return { facts, handoffTopics: handoff?.[1].trim() ?? "", raw: markdown };
}

/** The ids that exist in the knowledge base, for checking what a reply cites. */
export function kbIds(kb: Kb): Set<string> {
  return new Set(kb.facts.map((fact) => fact.id));
}

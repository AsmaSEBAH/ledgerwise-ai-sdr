// The approved knowledge base as the Settings page shows it. Pure: it only reshapes what parseKb read.
import type { Kb } from "./parse";

export type KbGroup = { title: string; facts: { text: string; toBeConfirmed: boolean }[] };

// The file's headings are written for the people who maintain it; the page says the same in the words of a salesperson.
const GROUP_TITLES: Record<string, string> = {
  Sender: "Who the emails come from",
  "About Ledgerwise": "About Ledgerwise",
  "Next step": "The next step, and pricing",
  Objections: "When a prospect pushes back",
};

/** The fact without its "(placeholder)" marker: the page shows a badge instead. */
function cleanText(text: string): string {
  return text.replace(/\(placeholder\)\s*/gi, "").trim();
}

export function kbForSettings(kb: Kb): { groups: KbGroup[]; handoffTopics: string; toBeConfirmed: number } {
  const groups: KbGroup[] = [];
  for (const fact of kb.facts) {
    const title = GROUP_TITLES[fact.section] ?? (fact.section || "Other");
    let group = groups.find((item) => item.title === title);
    if (!group) {
      group = { title, facts: [] };
      groups.push(group);
    }
    group.facts.push({ text: cleanText(fact.text), toBeConfirmed: fact.placeholder });
  }
  return { groups, handoffTopics: kb.handoffTopics, toBeConfirmed: kb.facts.filter((fact) => fact.placeholder).length };
}

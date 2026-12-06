// Shared by the reply tests only: the real approved knowledge base and the real evaluation messages.
import { readFileSync } from "node:fs";
import path from "node:path";
import { parseKb } from "@/lib/kb/parse";

export const kb = parseKb(readFileSync(path.join(process.cwd(), "docs", "ledgerwise-kb.md"), "utf8"));

export type EvalCase = { id: string; category: string; message: string; expected: string[] };
export const evalCases: EvalCase[] = (JSON.parse(readFileSync(path.join(process.cwd(), "eval", "replies.json"), "utf8")) as { cases: EvalCase[] }).cases;

export const messageOf = (id: string): string => {
  const found = evalCases.find((item) => item.id === id);
  if (!found) throw new Error(`no evaluation case ${id}`);
  return found.message;
};

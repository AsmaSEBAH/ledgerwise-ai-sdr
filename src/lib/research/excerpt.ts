// Keeps what we send to the language model short. Long pages cost tokens and time, and a news
// article that lists many brands would also tempt the model to mix them up.
// Pure functions.
import { normalizeForMatch } from "./verify-quote";

export const MAX_PROMPT_CHARS_PER_PAGE = 12_000;
const WINDOW_CHARS = 1_500; // text kept on each side of a mention of the company

/** The first MAX characters of a page, cut at a line break when possible. */
export function firstChars(text: string, max = MAX_PROMPT_CHARS_PER_PAGE): string {
  if (text.length <= max) return text;
  const cut = text.lastIndexOf("\n", max);
  return text.slice(0, cut > max * 0.7 ? cut : max);
}

/**
 * For a page that is not the company's own (an article, a search result): the parts of the text
 * around mentions of the company. Falls back to the start of the page when the name is not found.
 * Positions are found in the original text with a case-insensitive search, so the excerpt is
 * always a real piece of the page.
 */
export function excerptAround(text: string, names: string[], max = MAX_PROMPT_CHARS_PER_PAGE): string {
  if (text.length <= max) return text;

  const lower = text.toLowerCase();
  const windows: [number, number][] = [];
  for (const name of names.map((n) => n.trim().toLowerCase()).filter((n) => n.length >= 3)) {
    for (let at = lower.indexOf(name); at !== -1; at = lower.indexOf(name, at + name.length)) {
      windows.push([Math.max(0, at - WINDOW_CHARS), Math.min(text.length, at + name.length + WINDOW_CHARS)]);
    }
  }
  if (windows.length === 0) return firstChars(text, max);

  // Merge windows that overlap, then keep them in page order until the budget is used.
  windows.sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const window of windows) {
    const last = merged[merged.length - 1];
    if (last && window[0] <= last[1]) last[1] = Math.max(last[1], window[1]);
    else merged.push([...window]);
  }

  const parts: string[] = [];
  let used = 0;
  for (const [start, end] of merged) {
    const piece = text.slice(start, Math.min(end, start + (max - used)));
    if (!piece) break;
    parts.push(piece);
    used += piece.length;
    if (used >= max) break;
  }
  return parts.join("\n[...]\n");
}

/** True when the page text mentions the company at all (used before spending a model call on it). */
export function mentionsCompany(text: string, names: string[]): boolean {
  const normalized = normalizeForMatch(text);
  return names.some((name) => name.trim().length >= 3 && normalized.includes(normalizeForMatch(name)));
}

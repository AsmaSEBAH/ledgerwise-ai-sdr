// Builds the final first email around the text the model wrote. Pure.
//
// The model writes only the middle of the email. Code adds the greeting, the signature and the stop
// line, so they are always exactly right and always there.
import { SIGNATURE, STOP_LINE } from "./validators";

const GREETING_LINE = /^\s*(?:hi|hello|hey|dear)\b[^\n]*[,:]?\s*$/i;
const SIGN_OFF_LINE = /^\s*(?:best|thanks|thank you|regards|kind regards|warm regards|cheers|sincerely|best regards)[,!.]?\s*$/i;

const NAME_WORD = /^[\p{L}][\p{L}'’-]*$/u;
// A doctor or a professor is greeted with the title and the last name ("Hi Dr. Li,"), as people
// expect. "Mr", "Mrs", "Ms" are dropped and the first name is used, as for everyone else.
const FORMAL_TITLES: Record<string, string> = { dr: "Dr.", doctor: "Dr.", prof: "Prof.", professor: "Prof." };
const PLAIN_TITLES = new Set(["mr", "mrs", "ms", "miss", "mx"]);

/**
 * The name for the greeting: "Jane Doe" → "Jane", "Dr. Lance Li" → "Dr. Li", "Ms. Jane Doe" → "Jane".
 * null when there is no usable name ("Hi there"). Credentials after a comma ("Jane Doe, PhD") are ignored.
 */
export function greetingName(fullName: string | null | undefined): string | null {
  const words = (fullName ?? "").split(",")[0].trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return null;
  const title = words[0].toLowerCase().replace(/\.$/, "");
  if (FORMAL_TITLES[title]) {
    const last = words.length >= 2 ? words[words.length - 1] : "";
    return NAME_WORD.test(last) ? `${FORMAL_TITLES[title]} ${last}` : null;
  }
  const first = PLAIN_TITLES.has(title) ? (words[1] ?? "") : words[0];
  return NAME_WORD.test(first) ? first : null;
}

/** Removes what the model may have added although it was told not to. */
export function cleanModelText(text: string): string {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  while (lines.length > 0 && (lines[0].trim() === "" || GREETING_LINE.test(lines[0]))) lines.shift();
  const isFraming = (line: string) =>
    line.trim() === "" ||
    SIGN_OFF_LINE.test(line) ||
    /^\s*sam(?:\s+carter)?\b[^\n]{0,30}$/i.test(line) ||
    line.includes("just reply 'stop'") ||
    line.includes('just reply "stop"');
  while (lines.length > 0 && isFraming(lines[lines.length - 1])) lines.pop();
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function composeEmailBody(name: string | null, modelText: string): string {
  const greeting = name ? `Hi ${name},` : "Hi there,";
  return `${greeting}\n\n${cleanModelText(modelText)}\n\n${SIGNATURE}\n\n${STOP_LINE}`;
}

/** The three parts the model writes (see prompt.ts). */
export type EmailParts = { opening: string; general: string; offer: string };

/** One line each, without a greeting or sign-off the model may have added. */
export function cleanParts(parts: EmailParts): EmailParts {
  const one = (text: string) => cleanModelText(text).replace(/\s+/g, " ").trim();
  return { opening: one(parts.opening), general: one(parts.general), offer: one(parts.offer) };
}

/** What the model wrote, as one text: the opening and the general sentence form the first paragraph, the offer the second. */
export function partsText(parts: EmailParts): string {
  return `${parts.opening} ${parts.general}\n\n${parts.offer}`;
}

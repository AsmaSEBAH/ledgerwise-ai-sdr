// Builds the final first email around the text the model wrote. Pure.
//
// The model writes only the middle of the email. Code adds the greeting, the signature and the stop
// line, so they are always exactly right and always there.
import { SIGNATURE, STOP_LINE } from "./validators";

const GREETING_LINE = /^\s*(?:hi|hello|hey|dear)\b[^\n]*[,:]?\s*$/i;
const SIGN_OFF_LINE = /^\s*(?:best|thanks|thank you|regards|kind regards|warm regards|cheers|sincerely|best regards)[,!.]?\s*$/i;

/** The first name for the greeting, or null when there is no named contact ("Hi there"). */
export function firstNameOf(fullName: string | null | undefined): string | null {
  const first = fullName?.trim().split(/\s+/)[0] ?? "";
  return /^[\p{L}][\p{L}'’-]*$/u.test(first) ? first : null;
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

export function composeEmailBody(firstName: string | null, modelText: string): string {
  const greeting = firstName ? `Hi ${firstName},` : "Hi there,";
  return `${greeting}\n\n${cleanModelText(modelText)}\n\n${SIGNATURE}\n\n${STOP_LINE}`;
}

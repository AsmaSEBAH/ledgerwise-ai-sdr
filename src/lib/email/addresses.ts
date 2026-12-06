// Addresses used in the demo. No email is ever delivered, so nothing here reaches a real inbox.

/** Sam Carter, the fictional sales rep. ".example" is a reserved name that can never be a real address. */
export const SENDER_EMAIL = "sam.carter@ledgerwise.example";

const asciiLetters = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");

/**
 * The address a first email is "sent" to. We have no verified email address for most contacts, so
 * the sandbox uses first.last@their-domain, or hello@ when no person is named. The screens say it
 * is a demo address. The suppression list matches on it, exactly as it would on a real one.
 */
export function sandboxAddress(contact: { name: string | null; email: string | null }, domain: string): string {
  if (contact.email) return contact.email.trim().toLowerCase();
  const parts = (contact.name ?? "").trim().split(/\s+/).map(asciiLetters).filter(Boolean);
  const local = parts.length >= 2 ? `${parts[0]}.${parts[parts.length - 1]}` : parts[0] ?? "hello";
  return `${local}@${domain.toLowerCase()}`;
}

/** "jane@brand.com" → "brand.com" (lowercase), or null when it is not an address. */
export function domainOfEmail(address: string): string | null {
  const at = address.lastIndexOf("@");
  const domain = at > 0 ? address.slice(at + 1).trim().toLowerCase() : "";
  return domain.includes(".") ? domain : null;
}

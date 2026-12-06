// The five Ledgerwise rules, written for the Settings page: what the rule is, and how the app makes
// sure of it. These are descriptions of what the code does (the code itself is in src/lib/write,
// src/lib/reply and src/lib/email); if the code changes, change the words here.

export type AssistantRule = { title: string; how: string };

export const ASSISTANT_RULES: AssistantRule[] = [
  {
    title: "It never quotes a price.",
    how:
      "Every email and every reply is checked by the app for money amounts and price statements: a dollar sign, “per month”, “starting at”, a discount and similar. " +
      "If one is found, the assistant writes the text again once. If it still fails, nothing is sent and a person decides. The same check runs on what you write yourself. " +
      "Pricing is only discussed on the intro call, and the facts the assistant may use contain no prices.",
  },
  {
    title: "It never says anything untrue about a company.",
    how:
      "A fact about a company is used only if the app found the exact words on a page, and can show you the link and the date of that page. An email may only use those facts, and the app checks that it does. " +
      "It may not use a number or a date that none of those facts show, and it may not use words like “this year” or “recently”, which can become false: it writes the date (“In March 2025, …”) or leaves the claim out. " +
      "It also answers only from the approved facts about Ledgerwise below, never from guesses.",
  },
  {
    title: "It stops when someone asks it to.",
    how:
      "Words like “stop”, “unsubscribe”, “remove me” or “not interested” are caught by the app before any AI reads the message. The person and their company go on a do-not-contact list, " +
      "waiting emails are cancelled, the conversation is closed and nothing is sent. The sending step itself refuses anyone on that list, so even a mistake elsewhere cannot send them an email.",
  },
  {
    title: "It is honest about being an AI.",
    how:
      "If someone asks whether they are talking to a bot, the assistant says it is an AI assistant working with Sam and the Ledgerwise team, and offers a person. " +
      "The app writes that answer itself and checks that it is there. The assistant never claims to be a person.",
  },
  {
    title: "When it is not sure, a person decides.",
    how:
      "If the assistant is not confident, if the question is not covered by the approved facts (taxes, payroll, contracts, discounts, a different contact and similar), or if any check fails, " +
      "the conversation is marked “Needs you”, a suggested reply is prepared and nothing is sent.",
  },
];

/** Said under the rules: this build never sends a real email. */
export const DEMO_NOTE =
  "In this demo, no real email is ever sent. Emails are only stored, prospect replies come from the “Demo tools” panel on a conversation, and call invitations go to a demo address, never to a prospect.";

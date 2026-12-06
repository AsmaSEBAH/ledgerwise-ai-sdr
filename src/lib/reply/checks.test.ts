import { describe, expect, it } from "vitest";
import { failedChecks } from "@/lib/write/validators";
import { aiDisclosureCheck, notHumanCheck, validateReply } from "./checks";
import { AI_DISCLOSURE, confirmBookingText, declinePriceText, disclosureText, offerTimesText, suggestedDraft, timeNotFreeText, wrapReply } from "./compose";

const SLOTS = ["2026-12-07T16:00:00.000Z", "2026-12-08T19:00:00.000Z", "2026-12-09T16:00:00.000Z"];
const reply = (text: string) => wrapReply("Jane", text);
const failedNames = (body: string, askedIfBot = false) => failedChecks(validateReply(body, { askedIfBot, requireSignature: true })).map((check) => check.check);

describe("price rule on replies", () => {
  it.each(["It's $500 a month.", "Our packages start at 400 dollars", "That costs less than your bookkeeper", "about 2k per month"])("refuses: %s", (text) => {
    expect(failedNames(reply(text))).toContain("no_price");
  });

  it("allows the honest answer to a price question", () => {
    expect(failedNames(reply("Pricing depends on your setup, so we cover it on the intro call."))).toEqual([]);
  });
});

describe("never claims to be human", () => {
  it.each(["I'm a real person, don't worry.", "I am not a bot!", "This is a person writing to you.", "No, I'm human.", "I'm Sam, nice to meet you", "I wrote this myself."])("refuses: %s", (text) => {
    expect(notHumanCheck(text).passed).toBe(false);
  });
  it("accepts the honest wording", () => {
    expect(notHumanCheck(AI_DISCLOSURE).passed).toBe(true);
  });
});

describe("AI disclosure", () => {
  it("the fixed wording passes every check", () => {
    expect(failedNames(wrapReply("Jane", disclosureText()), true)).toEqual([]);
    expect(disclosureText()).toContain("I'm an AI assistant working with Sam and the Ledgerwise team. Sam reads every conversation and can join anytime.");
  });
  it("a reply to 'are you a bot?' without the disclosure is refused", () => {
    expect(failedNames(reply("Happy to help! Want to set up a call?"), true)).toContain("ai_disclosure");
    expect(aiDisclosureCheck("I'm an AI assistant.").passed).toBe(false); // says it, but offers no person
  });
  it("is not required when nobody asked", () => {
    expect(failedNames(reply("Happy to help!"), false)).toEqual([]);
  });
});

describe("reply shape", () => {
  it("must be signed Sam Carter, Ledgerwise", () => {
    expect(failedNames("Hi Jane,\n\nThanks!")).toContain("signature");
  });
  it("a human's reply is not forced to carry the assistant's signature", () => {
    expect(failedChecks(validateReply("Hi Jane, thanks!", { askedIfBot: false, requireSignature: false }))).toEqual([]);
  });
  it("is refused when far too long", () => {
    expect(failedNames(reply("word ".repeat(200)))).toContain("length");
  });
});

describe("the fixed texts never break a rule", () => {
  const texts = {
    offer: offerTimesText(SLOTS), price: declinePriceText(SLOTS), notFree: timeNotFreeText(SLOTS), confirmed: confirmBookingText(SLOTS[0]),
    out: suggestedDraft("out_of_office"), wrong: suggestedDraft("wrong_person"), other: suggestedDraft("other"),
  };
  it.each(Object.entries(texts))("%s", (_name, text) => {
    expect(failedNames(reply(text))).toEqual([]);
  });
  it("lists the three times in New York time with the zone label", () => {
    expect(texts.offer).toContain("Monday, Dec 7 at 11:00 AM ET");
    expect(texts.offer).toContain("Tuesday, Dec 8 at 2:00 PM ET");
  });
  it("the price answer gives no number and says pricing is covered on the call", () => {
    expect(texts.price).not.toMatch(/[$€£]|\d+\s?(?:usd|dollars)/i);
    expect(texts.price).toContain("covered on a short intro call");
  });
});

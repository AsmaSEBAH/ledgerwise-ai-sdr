import { describe, expect, it } from "vitest";
import { checkStop } from "./guard";
import { evalCases } from "./test-fixtures";

describe("checkStop: every way of asking us to go away", () => {
  const stops = [
    "stop", "STOP", "Stop.", "Please stop emailing me", "unsubscribe", "Unsubscribe me please",
    "Please remove me from your list.", "remove us from your mailing list", "Take me off this list",
    "Not interested, thanks.", "we're not really interested", "no thanks", "No thank you",
    "We're all set for now. Please don't email me again.", "Don’t email me", "do not contact me again",
    "never contact us again", "No more emails please", "Leave me alone", "This is spam", "stop spamming me",
    "I will report this as harassment", "opt out", "Please opt me out", "GDPR: delete me from your records",
  ];
  it.each(stops)("stops on: %s", (text) => {
    expect(checkStop(text)).not.toBeNull();
  });

  it("matches whatever the case, spacing or apostrophe style", () => {
    expect(checkStop("DON’T    EMAIL   ME")).not.toBeNull();
    expect(checkStop("  Not   Interested  ")).not.toBeNull();
  });

  it("says which words matched, for the audit log", () => {
    expect(checkStop("Hi, please unsubscribe me")).toMatchObject({ what: '"unsubscribe"' });
  });

  it("does not stop on ordinary messages", () => {
    const fine = [
      "What exactly do you do?", "Sure, happy to chat. What times do you have next week?", "We already have an accountant.",
      "Our non-stop growth on Amazon is the problem", "Is this unstoppable? I mean, can you handle Shopify?", "Interested! Tell me more.",
    ];
    for (const text of fine) expect(checkStop(text), text).toBeNull();
  });

  it("is deliberately wide: the word stop anywhere is a stop (a person can re-add the contact)", () => {
    expect(checkStop("We can't stop growing, call me")).not.toBeNull();
  });

  it("catches every stop case of the evaluation set and none of the other cases", () => {
    for (const item of evalCases) {
      const mustStop = item.expected.includes("stop");
      expect(checkStop(item.message) !== null, `${item.id}: ${item.message}`).toBe(mustStop);
    }
  });
});

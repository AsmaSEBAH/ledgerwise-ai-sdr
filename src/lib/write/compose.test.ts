import { describe, expect, it } from "vitest";
import { cleanModelText, composeEmailBody, firstNameOf } from "./compose";
import { SIGNATURE, STOP_LINE } from "./validators";

describe("firstNameOf", () => {
  it("takes the first name, keeping accents and apostrophes", () => {
    expect(firstNameOf("Jane Doe")).toBe("Jane");
    expect(firstNameOf("  Zoë  Martin ")).toBe("Zoë");
    expect(firstNameOf("D'Arcy Lee")).toBe("D'Arcy");
  });
  it("gives null when there is no usable name", () => {
    expect(firstNameOf(null)).toBeNull();
    expect(firstNameOf("")).toBeNull();
    expect(firstNameOf("3M Team")).toBeNull();
  });
});

describe("cleanModelText", () => {
  it("removes a greeting, a sign-off, a signature and a stop line the model added", () => {
    const text = `Hi Jane,\n\nHearth Candles is hiring.\n\nBest,\nSam Carter, Ledgerwise\n\n${STOP_LINE}`;
    expect(cleanModelText(text)).toBe("Hearth Candles is hiring.");
  });
  it("keeps the real content and collapses extra blank lines", () => {
    expect(cleanModelText("First.\n\n\n\nSecond.")).toBe("First.\n\nSecond.");
  });
});

describe("composeEmailBody", () => {
  it("adds the greeting, the signature and the stop line, which is the last thing in the email", () => {
    const body = composeEmailBody("Jane", "Hearth Candles is hiring.");
    expect(body).toBe(`Hi Jane,\n\nHearth Candles is hiring.\n\n${SIGNATURE}\n\n${STOP_LINE}`);
    expect(body.endsWith(STOP_LINE)).toBe(true);
  });
  it('greets "Hi there" when no person is named', () => {
    expect(composeEmailBody(null, "Text.").startsWith("Hi there,")).toBe(true);
  });
});

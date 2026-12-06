import { describe, expect, it } from "vitest";
import { rolePriority, roleMatches, roleSupportedByQuote } from "./people";

describe("roleMatches", () => {
  it("accepts founders, owners, CEOs, COOs, operations and finance leads", () => {
    for (const role of ["Founder", "Co-Founder & CEO", "Owner", "COO", "Head of Operations", "VP Finance", "Controller", "CFO", "Chief Operating Officer"]) {
      expect(roleMatches(role), role).toBe(true);
    }
  });

  it("rejects other roles", () => {
    for (const role of ["Marketing Manager", "Head of Design", "Intern", "Customer Support Lead", ""]) {
      expect(roleMatches(role), role).toBe(false);
    }
  });

  it("does not match a role word inside another word", () => {
    expect(roleMatches("Cool Hunter")).toBe(false); // contains "coo"
    expect(roleMatches("Foundership Coach")).toBe(false); // contains "founder" only as part of a longer word
  });
});

describe("roleSupportedByQuote", () => {
  it("accepts a role that the quote states", () => {
    expect(roleSupportedByQuote("Founder", "Our founder, Maria Alvarez, started Hearth in 2019")).toBe(true);
    expect(roleSupportedByQuote("Founder & CEO", "Maria Alvarez, Founder & CEO of Hearth")).toBe(true);
  });

  it("rejects a bigger role than the quote proves", () => {
    expect(roleSupportedByQuote("Founder & CEO", "Our founder, Maria Alvarez, started Hearth")).toBe(false);
    expect(roleSupportedByQuote("Co-Founder", "Maria Alvarez is the founder")).toBe(false);
  });

  it("rejects a role that the quote does not mention at all", () => {
    expect(roleSupportedByQuote("COO", "Maria Alvarez started Hearth in 2019")).toBe(false);
  });

  it("rejects a role that is not a decision maker", () => {
    expect(roleSupportedByQuote("Marketing Manager", "Maria Alvarez, Marketing Manager")).toBe(false);
  });

  // Found in the first real run: "Ben Lewis, who is Chief Executive Officer" was rejected as proof of "CEO".
  it("accepts the long and the short form of the same role", () => {
    expect(roleSupportedByQuote("CEO", "led by Ben Lewis, who is Chief Executive Officer")).toBe(true);
    expect(roleSupportedByQuote("Chief Executive Officer", "Ben Lewis, CEO of Little Spoon")).toBe(true);
    expect(roleSupportedByQuote("CFO", "Dana Kim, Chief Financial Officer")).toBe(true);
    expect(roleSupportedByQuote("Cofounder", "Maria Alvarez, co-founder of Hearth")).toBe(true);
  });

  it("accepts a plural in the quote", () => {
    expect(roleSupportedByQuote("Co-Founder", "led by co-founders Ben Lewis and Angela Vranich")).toBe(true);
  });

  // Found in a real run: "Michael Segal founded Skylight in 2014." was rejected as proof of "founder".
  it("accepts the verb 'founded' right next to the person's name", () => {
    expect(roleSupportedByQuote("Founder", "Michael Segal founded Skylight in 2014.", "Michael Segal")).toBe(true);
    expect(roleSupportedByQuote("Founder", "Skylight was founded by Michael Segal in 2014", "Michael Segal")).toBe(true);
    expect(roleSupportedByQuote("Co-Founder", "Ben Lewis co-founded Little Spoon in 2017", "Ben Lewis")).toBe(true);
  });

  it("does not stretch 'founded' further than the quote goes", () => {
    // The verb is not next to the name: nothing says who founded it.
    expect(roleSupportedByQuote("Founder", "Michael Segal joined Skylight, founded in 2014", "Michael Segal")).toBe(false);
    // "founded" does not prove "co-founder", and it never proves CEO.
    expect(roleSupportedByQuote("Co-Founder", "Michael Segal founded Skylight", "Michael Segal")).toBe(false);
    expect(roleSupportedByQuote("Founder & CEO", "Michael Segal founded Skylight", "Michael Segal")).toBe(false);
    // Without the name, the verb is not used at all.
    expect(roleSupportedByQuote("Founder", "Michael Segal founded Skylight in 2014.")).toBe(false);
  });

  it("does not treat different roles as the same", () => {
    expect(roleSupportedByQuote("CFO", "Ben Lewis, Chief Executive Officer")).toBe(false);
    expect(roleSupportedByQuote("COO", "Ben Lewis, CEO")).toBe(false);
  });
});

describe("rolePriority", () => {
  it("ranks founders and owners above operations, and operations above finance", () => {
    expect(rolePriority("Founder")).toBeLessThan(rolePriority("COO"));
    expect(rolePriority("COO")).toBeLessThan(rolePriority("Controller"));
    expect(rolePriority("CEO")).toBe(0);
  });
});

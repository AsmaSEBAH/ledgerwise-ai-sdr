import { describe, expect, it } from "vitest";
import { sandboxAddress, domainOfEmail } from "./addresses";
import { sendEmail, SendRefusedError, type EmailSender, type EmailToSend, type SendStore } from "./send";
import { findSuppression, suppressionsFor, type SuppressionRow } from "./suppression";

const email: EmailToSend = {
  id: 1,
  contactId: 7,
  threadId: null,
  toEmail: "jane.doe@hearthcandles.com",
  subject: "Hello",
  body: "Body",
  companyDomain: "hearthcandles.com",
};

/** An in-memory store and sender: they remember what the code asked them to do. */
function fakes(options: { suppressions?: SuppressionRow[]; paused?: boolean } = {}) {
  const sent: string[] = [];
  const marked: number[] = [];
  const store: SendStore = {
    loadSuppressions: async () => options.suppressions ?? [],
    isPaused: async () => options.paused ?? false,
    ensureThread: async (item) => item.threadId ?? 55,
    markSent: async (emailId) => {
      marked.push(emailId);
    },
  };
  const sender: EmailSender = {
    send: async (message) => {
      sent.push(message.toEmail);
      return { messageId: 99 };
    },
  };
  return { store, sender, sent, marked };
}

const deps = (f: ReturnType<typeof fakes>) => ({ store: f.store, sender: f.sender, fromEmail: "sam.carter@ledgerwise.example" });

describe("sendEmail", () => {
  it("stores the email and marks it sent when nobody is suppressed", async () => {
    const f = fakes();
    const result = await sendEmail(email, deps(f));
    expect(result).toEqual({ threadId: 55, messageId: 99 });
    expect(f.sent).toEqual(["jane.doe@hearthcandles.com"]);
    expect(f.marked).toEqual([1]);
  });

  it("REFUSES a suppressed contact: nothing is sent and nothing is marked sent", async () => {
    const f = fakes({ suppressions: [{ kind: "email", value: "jane.doe@hearthcandles.com" }] });
    const error = await sendEmail(email, deps(f)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(SendRefusedError);
    expect((error as SendRefusedError).code).toBe("suppressed");
    expect(f.sent).toEqual([]);
    expect(f.marked).toEqual([]);
  });

  it("REFUSES a suppressed company, even for another person at that company", async () => {
    const f = fakes({ suppressions: [{ kind: "domain", value: "hearthcandles.com" }] });
    await expect(sendEmail({ ...email, toEmail: "someone.else@hearthcandles.com" }, deps(f))).rejects.toMatchObject({ code: "suppressed" });
    expect(f.sent).toEqual([]);
  });

  it("REFUSES when the company's website is suppressed, even if the address uses another domain", async () => {
    const f = fakes({ suppressions: [{ kind: "domain", value: "hearthcandles.com" }] });
    await expect(sendEmail({ ...email, toEmail: "jane@gmail.com" }, deps(f))).rejects.toMatchObject({ code: "suppressed" });
    expect(f.sent).toEqual([]);
  });

  it("does not mix up companies: another domain on the list does not block this one", async () => {
    const f = fakes({ suppressions: [{ kind: "domain", value: "other.com" }, { kind: "email", value: "x@other.com" }] });
    await sendEmail(email, deps(f));
    expect(f.sent).toHaveLength(1);
  });

  it("refuses while the assistant is paused", async () => {
    const f = fakes({ paused: true });
    await expect(sendEmail(email, deps(f))).rejects.toMatchObject({ code: "paused" });
    expect(f.sent).toEqual([]);
  });
});

describe("findSuppression", () => {
  const rows: SuppressionRow[] = [
    { kind: "email", value: "stop@brand.com" },
    { kind: "domain", value: "gone.com" },
  ];
  it("matches an address regardless of case and spaces", () => {
    expect(findSuppression(rows, "  STOP@Brand.com ")).toEqual(rows[0]);
  });
  it("matches the domain of the address or of the company", () => {
    expect(findSuppression(rows, "anyone@gone.com")).toEqual(rows[1]);
    expect(findSuppression(rows, "anyone@mail.com", "gone.com")).toEqual(rows[1]);
  });
  it("matches nothing otherwise, and an email entry never blocks its whole domain", () => {
    expect(findSuppression(rows, "other@brand.com", "brand.com")).toBeNull();
  });
});

describe("suppressionsFor", () => {
  it("stores the address and the company's domain, in lowercase", () => {
    expect(suppressionsFor("Jane@Brand.com", "Brand.com")).toEqual([
      { kind: "email", value: "jane@brand.com" },
      { kind: "domain", value: "brand.com" },
    ]);
  });
});

describe("sandboxAddress", () => {
  it("uses first.last at the company's domain, without accents or punctuation", () => {
    expect(sandboxAddress({ name: "Zoë O'Neil", email: null }, "Brand.com")).toBe("zoe.oneil@brand.com");
  });
  it("uses a real address when we have one", () => {
    expect(sandboxAddress({ name: "Jane Doe", email: "Jane@Brand.com" }, "brand.com")).toBe("jane@brand.com");
  });
  it("falls back to hello@ when no person is named, and to the single name when there is only one", () => {
    expect(sandboxAddress({ name: null, email: null }, "brand.com")).toBe("hello@brand.com");
    expect(sandboxAddress({ name: "Madonna", email: null }, "brand.com")).toBe("madonna@brand.com");
  });
});

describe("domainOfEmail", () => {
  it("reads the domain, or null for text that is not an address", () => {
    expect(domainOfEmail("Jane@Brand.com")).toBe("brand.com");
    expect(domainOfEmail("not an address")).toBeNull();
    expect(domainOfEmail("a@b")).toBeNull();
  });
});

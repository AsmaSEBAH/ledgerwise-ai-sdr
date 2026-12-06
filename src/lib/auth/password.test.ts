import { describe, expect, it } from "vitest";
import { DUMMY_PASSWORD_HASH, hashPassword, verifyPassword } from "./password";

describe("password hashing", () => {
  it("accepts the right password", async () => {
    const passwordHash = await hashPassword("correct horse battery staple");
    expect(await verifyPassword("correct horse battery staple", passwordHash)).toBe(true);
  });

  it("rejects a wrong password", async () => {
    const passwordHash = await hashPassword("correct horse battery staple");
    expect(await verifyPassword("Correct horse battery staple", passwordHash)).toBe(false);
    expect(await verifyPassword("", passwordHash)).toBe(false);
  });

  it("never stores the password itself and salts every hash", async () => {
    const first = await hashPassword("same password");
    const second = await hashPassword("same password");
    expect(first).not.toContain("same password");
    expect(first).toMatch(/^\$2[aby]\$12\$/); // bcrypt, cost 12
    expect(first).not.toBe(second); // a random salt makes each hash different
  });

  it("uses a dummy hash for unknown emails that common passwords do not match", async () => {
    expect(await verifyPassword("", DUMMY_PASSWORD_HASH)).toBe(false);
    expect(await verifyPassword("password", DUMMY_PASSWORD_HASH)).toBe(false);
  });
});

// The shared secret of POST /api/inbound, where a real mailbox integration would deliver a prospect's
// reply. It is derived from AUTH_SECRET, so there is nothing new to configure or leak: whoever runs
// the app can compute it, and it is never printed or stored. Pure (Node crypto only).
import { createHmac, timingSafeEqual } from "node:crypto";

export const INBOUND_HEADER = "x-inbound-secret";

export function deriveInboundSecret(authSecret: string): string {
  return createHmac("sha256", authSecret).update("ledgerwise-inbound-webhook-v1").digest("hex");
}

/** Constant-time comparison, so the check does not leak how many characters were right. */
export function isValidInboundSecret(given: string | null, authSecret: string | undefined): boolean {
  if (!given || !authSecret) return false;
  const expected = Buffer.from(deriveInboundSecret(authSecret));
  const actual = Buffer.from(given);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

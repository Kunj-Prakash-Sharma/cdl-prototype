// The key that locks an institution code to one mobile number (D107, docs/specs/institution-phone-lists.md). Server
// only (node:crypto). Pure: the secret is passed in, so tests need no env. auth/service.ts is the only caller; no other
// module computes these keys, because auth owns phone numbers.
import { createHmac } from "node:crypto";

/** What `phoneMatchKey` hashes before the number: keeps these keys apart from every other HMAC of a phone. */
const PURPOSE = "offer-phone:";

/**
 * HMAC-SHA256(secret, "offer-phone:" + e164), hex. Stored as `offer_codes.phone_key`; the number itself is never stored.
 * Different from the OTP throttle's `phoneHash` (other secret, no purpose prefix), so one can never stand in for the
 * other.
 */
export function phoneMatchKey(secret: string, e164: string): string {
  return createHmac("sha256", secret)
    .update(PURPOSE + e164)
    .digest("hex");
}

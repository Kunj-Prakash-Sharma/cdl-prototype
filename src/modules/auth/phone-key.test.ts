import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { normalizePhone } from "@/lib/phone";
import { phoneMatchKey } from "./phone-key";

const SECRET = "unit-test-phone-match-key-0123456789abcdef";

describe("phoneMatchKey (D103)", () => {
  it("is stable: the same number and secret give the same 64-character hex key", () => {
    const key = phoneMatchKey(SECRET, "+919876543210");
    expect(key).toMatch(/^[0-9a-f]{64}$/);
    expect(phoneMatchKey(SECRET, "+919876543210")).toBe(key);
  });

  it("differs from the OTP throttle's phoneHash style (a plain HMAC of the number)", () => {
    const plain = createHmac("sha256", SECRET).update("+919876543210").digest("hex");
    expect(phoneMatchKey(SECRET, "+919876543210")).not.toBe(plain);
  });

  it("gives one key for one number written two ways (after normalising, as phoneKeys does)", () => {
    const a = phoneMatchKey(SECRET, normalizePhone("9876543210")!);
    const b = phoneMatchKey(SECRET, normalizePhone("+91 98765 43210")!);
    expect(a).toBe(b);
  });

  it("changes with the number and with the secret", () => {
    const key = phoneMatchKey(SECRET, "+919876543210");
    expect(phoneMatchKey(SECRET, "+919876543211")).not.toBe(key);
    expect(phoneMatchKey(`${SECRET}-other`, "+919876543210")).not.toBe(key);
  });
});

// Shared by the fake server adapter and the fake branch of client.ts (dev, tests, e2e). It has the same shape as a real
// Razorpay signature (64 hex characters), so it passes the same input checks as a real one.
export const FAKE_VALID_SIGNATURE = "f".repeat(64);

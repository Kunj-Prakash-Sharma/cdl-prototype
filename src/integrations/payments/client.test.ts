import { describe, expect, it } from "vitest";
import { razorpayPrefill } from "./client";

describe("razorpayPrefill (D101)", () => {
  it("fills name, email and phone, and locks phone and email", () => {
    expect(razorpayPrefill({ name: "Asha Verma", email: "asha@example.com", contact: "+919876543210" })).toEqual({
      prefill: { name: "Asha Verma", email: "asha@example.com", contact: "+919876543210" },
      readonly: { contact: true, email: true },
    });
  });

  it("never locks a field it could not fill", () => {
    expect(razorpayPrefill({ name: "", email: "", contact: null })).toEqual({
      prefill: { name: undefined, email: undefined, contact: undefined },
      readonly: { contact: false, email: false },
    });
  });

  it("adds nothing without a prefill", () => {
    expect(razorpayPrefill(undefined)).toEqual({});
  });
});

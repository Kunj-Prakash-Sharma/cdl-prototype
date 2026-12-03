import { describe, expect, it } from "vitest";
import {
  barLastDay,
  barTextLength,
  cleanBarText,
  couponLive,
  offerBarVisible,
  validateOfferBar,
  type BarCoupon,
  type OfferBarInput,
} from "./offer-bar";

const NOW = new Date("2026-12-03T10:00:00Z");
// The end of 15 Jan 2027, India time (exclusive): midnight IST = 18:30 UTC the day before.
const ENDS = new Date("2027-01-15T18:30:00Z");
const COUPON_ID = "6f1c2f9e-6f7a-4c3e-9a51-0d2b1f3c4a5b";

const coupon = (over: Partial<BarCoupon> = {}): BarCoupon => ({
  active: true,
  endsAt: ENDS,
  maxUses: null,
  usedCount: 0,
  ...over,
});
const input = (over: Partial<OfferBarInput> = {}): OfferBarInput => ({
  enabled: true,
  couponId: COUPON_ID,
  leadText: "New Year offer:",
  highlight: "25% off every course",
  ...over,
});

describe("cleanBarText", () => {
  it("trims and collapses inner spaces", () => {
    expect(cleanBarText("  New   Year  offer: ")).toBe("New Year offer:");
  });
  it("accepts 2 and 40 characters, refuses 1 and 41", () => {
    expect(cleanBarText("Hi")).toBe("Hi");
    expect(cleanBarText("A".repeat(40))).toBe("A".repeat(40));
    expect(cleanBarText("A")).toBeNull();
    expect(cleanBarText("A".repeat(41))).toBeNull();
    expect(cleanBarText("   ")).toBeNull();
  });
  it("counts the collapsed text, so padding never pushes it over 40", () => {
    expect(cleanBarText(`  ${"A".repeat(20)}     ${"B".repeat(19)}  `)).toBe(`${"A".repeat(20)} ${"B".repeat(19)}`);
  });
  it("counts an emoji as one character", () => {
    expect(cleanBarText(`${"A".repeat(39)}🎉`)).toBe(`${"A".repeat(39)}🎉`);
    expect(barTextLength("🎉 offer")).toBe(7);
  });
  it("refuses markup, newlines, tabs and other control characters instead of cleaning them", () => {
    expect(cleanBarText("<b>25% off</b>")).toBeNull();
    expect(cleanBarText("25% off >")).toBeNull();
    expect(cleanBarText("New Year\noffer")).toBeNull();
    expect(cleanBarText("New Year\r\noffer")).toBeNull();
    expect(cleanBarText("New\tYear")).toBeNull();
    expect(cleanBarText("New\u0000Year")).toBeNull();
    expect(cleanBarText("New\u0085Year")).toBeNull();
    expect(cleanBarText("New\u2028Year")).toBeNull();
  });
  it("keeps ordinary punctuation and symbols", () => {
    expect(cleanBarText("25% off & ₹99 courses!")).toBe("25% off & ₹99 courses!");
  });
});

describe("validateOfferBar", () => {
  it("returns the cleaned input", () => {
    expect(validateOfferBar(input({ leadText: " New  Year offer: " }), coupon(), NOW)).toEqual({
      ok: true,
      bar: input(),
    });
  });
  it("names the field with bad text", () => {
    expect(validateOfferBar(input({ leadText: "<b>" }), coupon(), NOW)).toEqual({ ok: false, reason: "bad_lead" });
    expect(validateOfferBar(input({ highlight: "x".repeat(41) }), coupon(), NOW)).toEqual({
      ok: false,
      reason: "bad_highlight",
    });
  });
  it("needs a coupon when on", () => {
    expect(validateOfferBar(input({ couponId: null }), null, NOW)).toEqual({ ok: false, reason: "coupon_required" });
  });
  it("refuses a coupon that is switched off, ended, used up or gone when on", () => {
    const refused = { ok: false, reason: "coupon_unavailable" };
    expect(validateOfferBar(input(), coupon({ active: false }), NOW)).toEqual(refused);
    expect(validateOfferBar(input(), coupon({ endsAt: NOW }), NOW)).toEqual(refused);
    expect(validateOfferBar(input(), coupon({ maxUses: 5, usedCount: 5 }), NOW)).toEqual(refused);
    expect(validateOfferBar(input(), null, NOW)).toEqual(refused);
  });
  it("keeps the settings when off, even with no coupon or a dead one", () => {
    expect(validateOfferBar(input({ enabled: false, couponId: null }), null, NOW).ok).toBe(true);
    expect(validateOfferBar(input({ enabled: false }), coupon({ active: false }), NOW).ok).toBe(true);
  });
  it("still checks the text when off", () => {
    expect(validateOfferBar(input({ enabled: false, leadText: "" }), null, NOW)).toEqual({
      ok: false,
      reason: "bad_lead",
    });
  });
});

describe("couponLive and offerBarVisible", () => {
  it("shows until the last millisecond and hides at the end", () => {
    expect(offerBarVisible({ enabled: true }, coupon(), new Date(ENDS.getTime() - 1))).toBe(true);
    expect(offerBarVisible({ enabled: true }, coupon(), ENDS)).toBe(false);
  });
  it("hides when the bar is off, missing or has no coupon", () => {
    expect(offerBarVisible({ enabled: false }, coupon(), NOW)).toBe(false);
    expect(offerBarVisible(null, coupon(), NOW)).toBe(false);
    expect(offerBarVisible({ enabled: true }, null, NOW)).toBe(false);
  });
  it("hides when the coupon is used up or switched off", () => {
    expect(offerBarVisible({ enabled: true }, coupon({ maxUses: 3, usedCount: 3 }), NOW)).toBe(false);
    expect(offerBarVisible({ enabled: true }, coupon({ maxUses: 3, usedCount: 2 }), NOW)).toBe(true);
    expect(offerBarVisible({ enabled: true }, coupon({ active: false }), NOW)).toBe(false);
  });
  it("treats an overshoot past max uses as used up", () => {
    expect(couponLive(coupon({ maxUses: 3, usedCount: 4 }), NOW)).toBe(false);
  });
});

describe("barLastDay", () => {
  it("is the India-time day before the end, with the year when it is not this year", () => {
    expect(barLastDay(ENDS, NOW)).toBe("15 Jan 2027");
    expect(barLastDay(ENDS, new Date("2027-01-02T10:00:00Z"))).toBe("15 Jan");
  });
  it("crosses the year boundary by India time, not UTC", () => {
    // 31 Dec 2026 20:00 UTC is already 1 Jan 2027 in India: the year is dropped.
    expect(barLastDay(ENDS, new Date("2026-12-31T20:00:00Z"))).toBe("15 Jan");
    // A coupon ending at midnight after 31 Dec 2026 (India time) works through 31 Dec.
    const endOfYear = new Date("2026-12-31T18:30:00Z");
    expect(barLastDay(endOfYear, NOW)).toBe("31 Dec");
    expect(barLastDay(endOfYear, new Date("2027-01-01T00:00:00Z"))).toBe("31 Dec 2026");
  });
});

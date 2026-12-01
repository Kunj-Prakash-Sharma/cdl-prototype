import { describe, expect, it } from "vitest";
import type { CouponRule } from "./coupons";
import { isPriced, priceOrder, type PricedProduct } from "./pricing";

const NOW = new Date("2026-12-01T10:00:00Z");
const course: PricedProduct = { kind: "course", slug: "python", pricePaise: 199900 };
const coupon = (over: Partial<CouponRule> = {}): CouponRule => ({
  kind: "percent",
  value: 10,
  productKind: null,
  productSlug: null,
  endsAt: new Date("2027-01-01T00:00:00Z"),
  maxUses: null,
  usedCount: 0,
  active: true,
  ...over,
});

describe("priceOrder", () => {
  it("charges the catalog price with no coupon", () => {
    expect(priceOrder(course, null, NOW)).toEqual({
      pricePaise: 199900,
      discountPaise: 0,
      amountPaise: 199900,
    });
  });

  it("takes a percent off the price, floored to whole paise", () => {
    expect(priceOrder(course, coupon({ value: 10 }), NOW)).toMatchObject({ discountPaise: 19990, amountPaise: 179910 });
    // 33% of 199900 = 65967 exactly; 7% of 1999 paise = 139.93 → 139
    expect(priceOrder(course, coupon({ value: 33 }), NOW)).toMatchObject({ discountPaise: 65967 });
    const odd = { ...course, pricePaise: 1999 };
    expect(priceOrder(odd, coupon({ value: 7 }), NOW)).toMatchObject({ discountPaise: 139, amountPaise: 1860 });
  });

  it("takes a fixed amount off the price", () => {
    expect(priceOrder(course, coupon({ kind: "fixed", value: 50000 }), NOW)).toMatchObject({
      discountPaise: 50000,
      amountPaise: 149900,
    });
  });

  it("never goes below ₹1 (100 paise)", () => {
    expect(priceOrder(course, coupon({ kind: "fixed", value: 199900 }), NOW)).toMatchObject({ amountPaise: 100 });
    expect(priceOrder(course, coupon({ kind: "fixed", value: 10_000_000 }), NOW)).toMatchObject({ amountPaise: 100 });
    const cheap = { ...course, pricePaise: 150 };
    expect(priceOrder(cheap, coupon({ value: 90 }), NOW)).toMatchObject({ discountPaise: 50, amountPaise: 100 });
  });

  it("always returns whole paise", () => {
    for (let pct = 1; pct <= 90; pct++) {
      const result = priceOrder({ ...course, pricePaise: 123457 }, coupon({ value: pct }), NOW);
      if (!isPriced(result)) throw new Error("expected a price");
      for (const v of Object.values(result)) expect(Number.isInteger(v)).toBe(true);
      expect(result.amountPaise + result.discountPaise).toBe(result.pricePaise);
    }
  });

  it("returns the coupon's error instead of a price", () => {
    expect(priceOrder(course, coupon({ active: false }), NOW)).toEqual({ ok: false, code: "coupon_invalid" });
    expect(priceOrder(course, coupon({ endsAt: NOW }), NOW)).toEqual({ ok: false, code: "coupon_expired" });
  });
});

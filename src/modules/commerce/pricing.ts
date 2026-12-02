// The price of an order (D84, D95). A pure function of the catalog product, the coupon and the time: the browser never
// sends an amount. All money is integer paise.
import { checkCoupon, type CouponCheck, type CouponRule } from "./coupons";
import { MIN_AMOUNT_PAISE, type PriceBreakdown, type ProductKind } from "./types";

export type PricedProduct = { kind: ProductKind; slug: string; pricePaise: number };

/** What a coupon takes off a price, before the ₹1 floor (applied once, in priceOrder). */
function rawDiscount(coupon: CouponRule, pricePaise: number): number {
  return coupon.kind === "percent" ? Math.floor((pricePaise * coupon.value) / 100) : coupon.value;
}

/**
 * The breakdown for a product with an optional coupon, or the coupon's error code. The amount is never below ₹1
 * (Razorpay's minimum): a discount that would go lower is cut back. The admin rules refuse such coupons at creation, so
 * the cut only matters for an unlimited fixed coupon on a cheap product.
 */
export function priceOrder(
  product: PricedProduct,
  coupon: CouponRule | null,
  now: Date,
  learnerUsedIt = false,
): PriceBreakdown | Extract<CouponCheck, { ok: false }> {
  const pricePaise = product.pricePaise;
  let discountPaise = 0;
  if (coupon) {
    const check = checkCoupon(coupon, product, now, learnerUsedIt);
    if (!check.ok) return check;
    const room = Math.max(0, pricePaise - MIN_AMOUNT_PAISE);
    discountPaise = Math.min(Math.max(0, rawDiscount(coupon, pricePaise)), room);
  }
  return {
    pricePaise,
    discountPaise,
    amountPaise: pricePaise - discountPaise,
  };
}

export const isPriced = (result: ReturnType<typeof priceOrder>): result is PriceBreakdown => "amountPaise" in result;

// Safe to import from client components: types and constants only, no server code.
// Codes are the contract; the UI owns all wording (same idea as leads' and auth's error codes).
export const COMMERCE_ERROR_CODES = [
  "invalid_input", // the input failed validation
  "not_found", // no such product or order (or the order belongs to someone else)
  "already_owned", // a single course the learner already has
  "coupon_invalid", // no such code, or it is switched off
  "coupon_expired", // the code's end date has passed
  "coupon_used_up", // the code reached its max uses
  "coupon_not_for_this", // the code is limited to another course or bundle
  "gateway_error", // the payment gateway could not start the payment
  "invalid_signature", // the payment confirmation did not verify
  "rate_limited", // too many tries in an hour (see retryAfterSec)
  "forbidden", // the caller is not an admin
  "duplicate_code", // admin: a coupon with this code exists
  "login_required", // nobody is logged in: the checkout shows its own OTP step (D101)
  "details_required", // the buyer has no name or no contact email yet (D101)
  "name_invalid", // the name is not a name (format or an abuse word)
  "name_blocked", // the name is a self-harm phrase: refused, and the helpline is shown (D70)
  "email_invalid", // not an email address
  "unknown", // anything unexpected
] as const;
export type CommerceErrorCode = (typeof COMMERCE_ERROR_CODES)[number];

/** Why the admin's new coupon was refused (D99). The admin form owns the wording. */
export const COUPON_RULE_ERRORS = [
  "bad_code", // not 4–20 letters or digits
  "bad_percent", // percent outside 1–90
  "bad_fixed", // fixed amount below ₹1
  "fixed_too_high", // would leave less than ₹1 on the product it is limited to
  "unknown_product", // limited to a course or bundle that does not exist
  "ends_in_past", // the end date has already passed
  "bad_max_uses", // max uses below 1
] as const;
export type CouponRuleError = (typeof COUPON_RULE_ERRORS)[number];

export type CommerceResult<T extends object = object> =
  ({ ok: true } & T) | { ok: false; code: CommerceErrorCode; retryAfterSec?: number; reason?: CouponRuleError };

export const PRODUCT_KINDS = ["course", "bundle"] as const;
export type ProductKind = (typeof PRODUCT_KINDS)[number];

export const ORDER_STATUSES = ["created", "paid", "failed", "refunded"] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const COUPON_KINDS = ["percent", "fixed"] as const;
export type CouponKind = (typeof COUPON_KINDS)[number];

/** Razorpay's smallest charge (₹1). No coupon may take an order below it. */
export const MIN_AMOUNT_PAISE = 100;
/** Percent coupons are 1–90 (D99). */
export const MAX_PERCENT = 90;

/** The price breakdown the learner sees, in paise. */
export type PriceBreakdown = {
  pricePaise: number;
  discountPaise: number;
  amountPaise: number;
};

/** An advertised code that works on a product right now, and what the product costs with it. */
export type Offer = { code: string; amountPaise: number };

/** What the checkout shows for a product. Plain data, safe for a client component. */
export type ProductView = {
  kind: ProductKind;
  slug: string;
  title: string;
  courses: { slug: string; title: string }[];
};

/** The learner's own name and contact email, as the checkout shows them (D101). "" / null when not given yet. */
export type BuyerView = { name: string; email: string | null };

/** One order as the admin purchases list shows it (D104). Plain data. */
export type AdminOrderRow = {
  id: string;
  productKind: ProductKind;
  productTitle: string;
  /** The buyer's name (PII, admin screen only). "" when they never gave one. */
  buyerName: string;
  pricePaise: number;
  discountPaise: number;
  amountPaise: number;
  refundedPaise: number;
  couponCode: string | null;
  status: OrderStatus;
  paymentRef: string | null;
  providerRef: string | null;
  /** This payment in the gateway's dashboard, or null (fake gateway, or no gateway id yet). */
  dashboardUrl: string | null;
  createdAt: string; // ISO
  paidAt: string | null; // ISO
};

export type AdminOrdersView = {
  rows: AdminOrderRow[];
  total: number; // matching the filters
  page: number;
  pageCount: number;
  stats: {
    /** Paid and refunded orders, minus what was refunded. */
    netRevenuePaise: number;
    paidOrders: number;
    netRevenueLast7DaysPaise: number;
    refundedPaise: number;
  };
};

/** A coupon as the admin list shows it. */
export type CouponView = {
  id: string;
  code: string;
  kind: CouponKind;
  value: number; // percent, or paise for a fixed coupon
  productKind: ProductKind | null;
  productSlug: string | null;
  endsAt: string; // ISO
  maxUses: number | null;
  usedCount: number;
  active: boolean;
  createdAt: string; // ISO
};

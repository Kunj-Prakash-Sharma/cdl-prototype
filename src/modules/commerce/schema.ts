// Orders, entitlements, coupons, the offer bar, institution offers and processed webhook events (docs/specs/payments.md,
// docs/specs/institution-offers.md, docs/specs/institution-phone-lists.md, docs/specs/offer-bar.md, D17, D84, D99,
// D105, D107, D108).
// Boundary exception, same as leads/schema.ts: this file imports `authUser` for the foreign keys ONLY. No commerce code
// reads or writes auth tables; it goes through auth/service.ts.
// PII: only `offer_codes.phone_key` (PII-derived) and `offer_codes.phone_last4` (partial number), D107. Orders hold our
// ids, the gateway's ids, amounts and a snapshot of what was sold.
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { authUser } from "@/modules/auth/schema";

const at = (name: string) => timestamp(name, { withTimezone: true });

export const productKind = pgEnum("product_kind", ["course", "bundle"]);
export const couponKind = pgEnum("coupon_kind", ["percent", "fixed"]);
export const orderStatus = pgEnum("order_status", ["created", "paid", "failed", "refunded"]);
/** `manual` = an admin gave access by hand (no order); `purchase` = a paid order granted it. */
export const entitlementSource = pgEnum("entitlement_source", ["manual", "purchase"]);

export const coupons = pgTable(
  "coupons",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    code: text("code").notNull(), // stored uppercase (coupons.ts normalizeCode)
    kind: couponKind("kind").notNull(),
    value: integer("value").notNull(), // percent 1–90, or fixed paise
    // Optional limit to one product. Both null = any course or bundle.
    productKind: productKind("product_kind"),
    productSlug: text("product_slug"),
    endsAt: at("ends_at").notNull(),
    maxUses: integer("max_uses"),
    usedCount: integer("used_count").notNull().default(0), // counted on paid (D99)
    // D106: each learner may use it once (a paid or refunded order with it). Off = the D84 behaviour.
    oncePerLearner: boolean("once_per_learner").notNull().default(false),
    active: boolean("active").notNull().default(true),
    createdBy: text("created_by").references(() => authUser.id, { onDelete: "set null" }),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("coupons_code_unique").on(t.code)],
);

// ---- Offer bar (D108) ----------------------------------------------------------------------------------------------
// The strip above the header: one row only (id = 1), edited at /admin/coupons/bar. No row = no bar. It advertises one
// public coupon; "ends 15 Jan" is read from that coupon, never stored. No PII: the texts are the admin's copy.

export const offerBar = pgTable(
  "offer_bar",
  {
    id: smallint("id").primaryKey().default(1),
    enabled: boolean("enabled").notNull().default(false),
    couponId: uuid("coupon_id").references(() => coupons.id, { onDelete: "set null" }),
    leadText: text("lead_text").notNull(), // plain text, 2–40 characters (offer-bar.ts)
    highlight: text("highlight").notNull(), // plain text, 2–40 characters (offer-bar.ts)
    updatedBy: text("updated_by").references(() => authUser.id, { onDelete: "set null" }),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  (t) => [check("offer_bar_single_row", sql`${t.id} = 1`)],
);

// ---- Institution offers (D105) -------------------------------------------------------------------------------------
// An offer for one school, college or university, with one single-use code per student. Separate from coupons, which
// keep their own rules. An institution's name is not personal data, and `used_by` is our user id only. The only PII is on
// codes from a phone list (D107): a keyed hash of the number and its last 4 digits, never the number itself.

export const offerDiscountKind = pgEnum("offer_discount_kind", ["percent", "fixed", "free"]);
export const offerStatus = pgEnum("offer_status", ["active", "paused"]);

export const offers = pgTable("offers", {
  id: uuid("id").primaryKey().defaultRandom(),
  institutionName: text("institution_name").notNull(),
  discountKind: offerDiscountKind("discount_kind").notNull(),
  discountValue: integer("discount_value").notNull(), // percent 1–99, fixed paise, 0 for free
  // "course:<slug>" / "bundle:<slug>". Null = every course and bundle.
  productRefs: text("product_refs").array(),
  startsAt: at("starts_at").notNull(), // inclusive
  endsAt: at("ends_at").notNull(), // exclusive
  status: offerStatus("status").notNull().default("active"),
  codePrefix: text("code_prefix").notNull(),
  createdBy: text("created_by").references(() => authUser.id, { onDelete: "set null" }),
  createdAt: at("created_at").notNull().defaultNow(),
  updatedAt: at("updated_at").notNull().defaultNow(),
});

export const offerCodes = pgTable(
  "offer_codes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    offerId: uuid("offer_id")
      .notNull()
      .references(() => offers.id, { onDelete: "restrict" }),
    code: text("code").notNull(), // canonical: uppercase, no dash (offers.ts normalizeOfferCode)
    batch: integer("batch").notNull().default(1), // 1 = made with the offer; +1 per "generate more"
    createdAt: at("created_at").notNull().defaultNow(),
    cancelledAt: at("cancelled_at"),
    // Set in the transaction that marks its order paid (markPaid). A refund does not give the code back.
    usedAt: at("used_at"),
    usedBy: text("used_by").references(() => authUser.id, { onDelete: "set null" }),
    // D107: a code from a phone list works only for the learner logged in with that number. Both null = a plain code.
    // PII-derived: HMAC-SHA256(PHONE_MATCH_KEY, "offer-phone:" + e164), hex, computed only by modules/auth. Never the number.
    phoneKey: text("phone_key"),
    // PII (partial number): the number's last 4 digits, for the admin screen and the slip ("For mobile ending 3210").
    phoneLast4: text("phone_last4"),
  },
  (t) => [
    uniqueIndex("offer_codes_code_unique").on(t.code),
    index("offer_codes_offer_batch_idx").on(t.offerId, t.batch),
    index("offer_codes_offer_used_by_idx").on(t.offerId, t.usedBy),
    check("offer_codes_phone_pair", sql`(${t.phoneKey} is null) = (${t.phoneLast4} is null)`),
    // One live (uncancelled) code per number per offer: the final guard of the import (D107).
    uniqueIndex("offer_codes_offer_phone_unique")
      .on(t.offerId, t.phoneKey)
      .where(sql`${t.phoneKey} is not null and ${t.cancelledAt} is null`),
    // The checkout's suggestion: a learner's open locked codes.
    index("offer_codes_phone_key_idx")
      .on(t.phoneKey)
      .where(sql`${t.phoneKey} is not null and ${t.usedAt} is null and ${t.cancelledAt} is null`),
  ],
);

export const orders = pgTable(
  "orders",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // A financial record: deleting a user with orders is refused (D64 data deletion is manual).
    userId: text("user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "restrict" }),
    productKind: productKind("product_kind").notNull(),
    productSlug: text("product_slug").notNull(),
    productTitle: text("product_title").notNull(), // snapshot
    courseSlugs: text("course_slugs").array().notNull(), // snapshot of what this order grants
    pricePaise: integer("price_paise").notNull(),
    discountPaise: integer("discount_paise").notNull().default(0),
    amountPaise: integer("amount_paise").notNull(),
    currency: text("currency").notNull().default("INR"),
    couponId: uuid("coupon_id").references(() => coupons.id, { onDelete: "set null" }),
    couponCode: text("coupon_code"), // the coupon, or the institution code as printed (D105)
    offerCodeId: uuid("offer_code_id").references(() => offerCodes.id, { onDelete: "restrict" }),
    status: orderStatus("status").notNull().default("created"),
    provider: text("provider").notNull(), // the gateway, or "free" for a ₹0 enrolment (D105)
    providerRef: text("provider_ref"), // the gateway's order id
    paymentRef: text("payment_ref"), // the gateway's payment id
    refundedPaise: integer("refunded_paise").notNull().default(0),
    paidAt: at("paid_at"),
    refundedAt: at("refunded_at"),
    receiptSentAt: at("receipt_sent_at"),
    createdAt: at("created_at").notNull().defaultNow(),
    updatedAt: at("updated_at").notNull().defaultNow(),
  },
  (t) => [
    unique("orders_provider_ref_unique").on(t.provider, t.providerRef),
    index("orders_payment_ref_idx").on(t.paymentRef),
    index("orders_user_created_idx").on(t.userId, t.createdAt),
    index("orders_offer_code_idx").on(t.offerCodeId),
  ],
);

export const entitlements = pgTable(
  "entitlements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => authUser.id, { onDelete: "cascade" }),
    courseSlug: text("course_slug").notNull(),
    source: entitlementSource("source").notNull().default("manual"),
    /** The paid order that granted this row; null for a manual grant. Orders are never deleted while they have rows. */
    orderId: uuid("order_id").references(() => orders.id, { onDelete: "restrict" }),
    grantedBy: text("granted_by"), // admin user id; null for purchases
    grantedAt: at("granted_at").notNull().defaultNow(),
    revokedAt: at("revoked_at"), // null = active
  },
  (t) => [
    // One row per course per order: a repeated markPaid grants nothing twice.
    unique("entitlements_order_course_unique").on(t.orderId, t.courseSlug),
    // Manual grants have no order, and NULLs never clash in the constraint above, so this index is what keeps a double
    // click (or a seed run twice) at one ACTIVE manual row per user and course. A revoked row does not block a new grant.
    uniqueIndex("entitlements_manual_active_unique")
      .on(t.userId, t.courseSlug)
      .where(sql`${t.orderId} is null and ${t.revokedAt} is null`),
    // Access = any active row for (user, course). A bundle and a single purchase each keep their own row, so refunding
    // one order never takes away access another order paid for.
    index("entitlements_active_user_idx")
      .on(t.userId)
      .where(sql`${t.revokedAt} is null`),
    // A purchase always names its order; a manual grant never does.
    check(
      "entitlements_source_order_check",
      sql`(${t.source} = 'purchase' and ${t.orderId} is not null) or (${t.source} = 'manual' and ${t.orderId} is null)`,
    ),
  ],
);

/** Webhook idempotency only: no payload is stored. */
export const paymentEvents = pgTable(
  "payment_events",
  {
    provider: text("provider").notNull(),
    eventId: text("event_id").notNull(),
    type: text("type").notNull(),
    receivedAt: at("received_at").notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.provider, t.eventId] })],
);

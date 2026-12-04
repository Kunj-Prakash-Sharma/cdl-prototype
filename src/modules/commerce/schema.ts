// Orders, entitlements, coupons and processed webhook events (docs/specs/payments.md, D17, D84, D99).
// Boundary exception, same as leads/schema.ts: this file imports `authUser` for the foreign keys ONLY. No commerce code
// reads or writes auth tables; it goes through auth/service.ts.
// No PII columns: orders hold our ids, the gateway's ids, amounts and a snapshot of what was sold.
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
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
    active: boolean("active").notNull().default(true),
    createdBy: text("created_by").references(() => authUser.id, { onDelete: "set null" }),
    createdAt: at("created_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("coupons_code_unique").on(t.code)],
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
    couponCode: text("coupon_code"),
    status: orderStatus("status").notNull().default("created"),
    provider: text("provider").notNull(),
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

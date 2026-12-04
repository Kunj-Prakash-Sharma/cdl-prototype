// Razorpay adapter (D92, D99). The only server file that imports the `razorpay` SDK. Hosted Standard Checkout: card and
// bank details are typed on Razorpay's page, never ours. Amounts stay in paise, as Razorpay sends them.
import { createHmac, timingSafeEqual } from "node:crypto";
import Razorpay from "razorpay";
import { z } from "zod";
import { brand } from "@/config/brand";
import { InvalidSignatureError, type PaymentEvent, type PaymentStatus, type PaymentsProvider } from "./types";

/** The few SDK calls we use, so tests can hand in a stub (no network). */
export interface RazorpayClient {
  orders: {
    create(params: {
      amount: number;
      currency: string;
      receipt: string;
      notes: Record<string, string>;
    }): Promise<{ id: string; status: string }>;
    fetch(orderId: string): Promise<{ id: string; status: string }>;
  };
  payments: {
    refund(paymentId: string, params: { amount: number }): Promise<{ id: string }>;
  };
}

export type RazorpayConfig = {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  /** Defaults to the real SDK client. */
  client?: RazorpayClient;
};

const hmacHex = (secret: string, data: string) => createHmac("sha256", secret).update(data).digest("hex");

/** Constant-time compare of two hex strings; false (never a throw) when the lengths differ. */
function sameHex(expected: string, given: string): boolean {
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(given, "utf8");
  return a.length === b.length && timingSafeEqual(a, b);
}

// Only the fields we read. Anything else in the payload is ignored (and never stored).
const notesSchema = z.union([z.record(z.string(), z.unknown()), z.array(z.unknown())]).optional();
const paise = z.number().int().nonnegative();
const paymentEntity = z.object({
  id: z.string().min(1),
  order_id: z.string().nullish(),
  amount: paise,
  notes: notesSchema,
});
const webhookSchema = z.object({
  event: z.string(),
  created_at: z.number().optional(),
  payload: z
    .object({
      payment: z.object({ entity: paymentEntity }).optional(),
      order: z
        .object({ entity: z.object({ id: z.string(), amount_paid: paise.optional(), notes: notesSchema }) })
        .optional(),
      refund: z
        .object({ entity: z.object({ id: z.string(), payment_id: z.string().min(1), amount: paise }) })
        .optional(),
    })
    .default({}),
});

/** Our order id from Razorpay `notes` (an object, or an empty array when there are none). */
function orderIdFrom(...notes: z.infer<typeof notesSchema>[]): string | null {
  for (const n of notes) {
    if (n && !Array.isArray(n) && typeof n.orderId === "string") return n.orderId;
  }
  return null;
}

const STATUS: Record<string, PaymentStatus> = { created: "created", attempted: "created", paid: "paid" };

/** The Razorpay dashboard (the same address in test and live mode; the mode is a switch inside the dashboard). */
const DASHBOARD = "https://dashboard.razorpay.com/app";
const PAYMENT_ID = /^pay_[A-Za-z0-9]{1,40}$/;
const ORDER_ID = /^order_[A-Za-z0-9]{1,40}$/;

export function createRazorpayPayments(config: RazorpayConfig): PaymentsProvider {
  let client = config.client;
  const sdk = (): RazorpayClient =>
    (client ??= new Razorpay({ key_id: config.keyId, key_secret: config.keySecret }) as unknown as RazorpayClient);

  return {
    async createOrder({ orderId, amountPaise, currency, description, notes }) {
      const order = await sdk().orders.create({ amount: amountPaise, currency, receipt: orderId, notes });
      return {
        providerRef: order.id,
        checkout: {
          provider: "razorpay",
          keyId: config.keyId,
          providerOrderId: order.id,
          amountPaise,
          currency,
          name: brand.name,
          description,
        },
      };
    },

    verifyCheckout({ providerRef, paymentRef, signature }) {
      return sameHex(hmacHex(config.keySecret, `${providerRef}|${paymentRef}`), signature);
    },

    parseWebhook(rawBody, headers) {
      const signature = headers["x-razorpay-signature"];
      if (!signature || !sameHex(hmacHex(config.webhookSecret, rawBody), signature)) throw new InvalidSignatureError();

      const parsed = webhookSchema.safeParse(JSON.parse(rawBody));
      if (!parsed.success) return null; // signed by Razorpay but not a shape we act on
      const { event, created_at, payload } = parsed.data;
      const occurredAt = created_at ? new Date(created_at * 1000) : new Date();
      const payment = payload.payment?.entity;
      // Razorpay sends a unique id per event; the fallback keeps replays idempotent if it is ever missing.
      const eventId = (id: string) => headers["x-razorpay-event-id"] || `${event}:${id}`;

      if (event === "order.paid" && payment) {
        const order = payload.order?.entity;
        return {
          eventId: eventId(payment.id),
          type: "payment.succeeded",
          providerRef: order?.id ?? payment.order_id ?? null,
          paymentRef: payment.id,
          orderId: orderIdFrom(order?.notes, payment.notes),
          amountPaise: payment.amount,
          occurredAt,
        } satisfies PaymentEvent;
      }
      if (event === "payment.failed" && payment) {
        return {
          eventId: eventId(payment.id),
          type: "payment.failed",
          providerRef: payment.order_id ?? null,
          paymentRef: payment.id,
          orderId: orderIdFrom(payment.notes),
          amountPaise: payment.amount,
          occurredAt,
        } satisfies PaymentEvent;
      }
      if (event === "refund.processed" && payload.refund) {
        const refund = payload.refund.entity;
        return {
          eventId: eventId(refund.id),
          type: "refund.processed",
          providerRef: payment?.order_id ?? null,
          paymentRef: refund.payment_id,
          orderId: orderIdFrom(payment?.notes),
          amountPaise: refund.amount,
          occurredAt,
        } satisfies PaymentEvent;
      }
      return null;
    },

    async getStatus(providerRef) {
      const order = await sdk().orders.fetch(providerRef);
      return STATUS[order.status] ?? "created";
    },

    async refund(paymentRef, amountPaise) {
      const refund = await sdk().payments.refund(paymentRef, { amount: amountPaise });
      return { refundRef: refund.id };
    },

    dashboardUrl({ paymentRef, providerRef }) {
      // The ids came from signed Razorpay data, but they go into an href: only the exact id shapes pass.
      if (paymentRef && PAYMENT_ID.test(paymentRef)) return `${DASHBOARD}/payments/${paymentRef}`;
      if (providerRef && ORDER_ID.test(providerRef)) return `${DASHBOARD}/orders/${providerRef}`;
      return null;
    },
  };
}

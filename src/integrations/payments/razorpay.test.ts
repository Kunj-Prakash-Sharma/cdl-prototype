// No network: the SDK client is a stub, and signatures are made here with Node's crypto, as Razorpay makes them.
import { createHmac } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { createRazorpayPayments, type RazorpayClient } from "./razorpay";
import { InvalidSignatureError } from "./types";

const KEY_SECRET = "test_key_secret";
const WEBHOOK_SECRET = "test_webhook_secret";
const hmac = (secret: string, data: string) => createHmac("sha256", secret).update(data).digest("hex");

function stubClient(): RazorpayClient {
  return {
    orders: {
      create: vi.fn(async () => ({ id: "order_ABC123xyz", status: "created" })),
      fetch: vi.fn(async () => ({ id: "order_ABC123xyz", status: "paid" })),
    },
    payments: { refund: vi.fn(async () => ({ id: "rfnd_1" })) },
  };
}

const make = (client = stubClient()) =>
  createRazorpayPayments({ keyId: "rzp_test_key", keySecret: KEY_SECRET, webhookSecret: WEBHOOK_SECRET, client });

const signed = (body: object, eventId = "evt_1") => {
  const raw = JSON.stringify(body);
  return { raw, headers: { "x-razorpay-signature": hmac(WEBHOOK_SECRET, raw), "x-razorpay-event-id": eventId } };
};

const ORDER_PAID = {
  event: "order.paid",
  created_at: 1_790_000_000,
  payload: {
    payment: { entity: { id: "pay_P1", order_id: "order_O1", amount: 249900, notes: [] } },
    order: { entity: { id: "order_O1", amount_paid: 249900, notes: { orderId: "our-order-id" } } },
  },
};

describe("razorpay createOrder", () => {
  it("creates the gateway order with our id only in notes, and hands out the public key id (never a secret)", async () => {
    const client = stubClient();
    const result = await make(client).createOrder({
      orderId: "our-order-id",
      amountPaise: 249900,
      currency: "INR",
      description: "Data Analytics Foundations",
      notes: { orderId: "our-order-id" },
    });
    expect(client.orders.create).toHaveBeenCalledWith({
      amount: 249900,
      currency: "INR",
      receipt: "our-order-id",
      notes: { orderId: "our-order-id" },
    });
    expect(result.providerRef).toBe("order_ABC123xyz");
    expect(result.checkout).toMatchObject({ provider: "razorpay", keyId: "rzp_test_key", amountPaise: 249900 });
    expect(JSON.stringify(result.checkout)).not.toContain(KEY_SECRET);
  });

  it("maps the gateway order status", async () => {
    expect(await make().getStatus("order_ABC123xyz")).toBe("paid");
  });
});

describe("razorpay verifyCheckout", () => {
  const providerRef = "order_O1";
  const paymentRef = "pay_P1";
  const good = hmac(KEY_SECRET, `${providerRef}|${paymentRef}`);

  it("accepts the HMAC of order_id|payment_id made with the key secret", () => {
    expect(make().verifyCheckout({ providerRef, paymentRef, signature: good })).toBe(true);
  });

  it("refuses a tampered payment, order or signature, and a signature of the wrong length", () => {
    const p = make();
    expect(p.verifyCheckout({ providerRef, paymentRef: "pay_P2", signature: good })).toBe(false);
    expect(p.verifyCheckout({ providerRef: "order_O2", paymentRef, signature: good })).toBe(false);
    expect(
      p.verifyCheckout({ providerRef, paymentRef, signature: good.replace(/.$/, good.endsWith("0") ? "1" : "0") }),
    ).toBe(false);
    expect(p.verifyCheckout({ providerRef, paymentRef, signature: "abc" })).toBe(false);
    // Made with the webhook secret instead of the key secret
    expect(
      p.verifyCheckout({ providerRef, paymentRef, signature: hmac(WEBHOOK_SECRET, `${providerRef}|${paymentRef}`) }),
    ).toBe(false);
  });
});

describe("razorpay parseWebhook", () => {
  it("maps a signed order.paid to payment.succeeded, in paise, with the event id and our order id", () => {
    const { raw, headers } = signed(ORDER_PAID, "evt_paid_1");
    expect(make().parseWebhook(raw, headers)).toEqual({
      eventId: "evt_paid_1",
      type: "payment.succeeded",
      providerRef: "order_O1",
      paymentRef: "pay_P1",
      orderId: "our-order-id",
      amountPaise: 249900,
      occurredAt: new Date(1_790_000_000 * 1000),
    });
  });

  it("throws on a bad or missing signature, and on a body changed after signing", () => {
    const { raw, headers } = signed(ORDER_PAID);
    const p = make();
    expect(() => p.parseWebhook(raw, { ...headers, "x-razorpay-signature": "0".repeat(64) })).toThrow(
      InvalidSignatureError,
    );
    expect(() => p.parseWebhook(raw, { "x-razorpay-event-id": "evt_1" })).toThrow(InvalidSignatureError);
    expect(() => p.parseWebhook(raw.replace("249900", "100"), headers)).toThrow(InvalidSignatureError);
  });

  it("returns null for an event we do not act on", () => {
    const { raw, headers } = signed({ event: "payment.authorized", payload: ORDER_PAID.payload });
    expect(make().parseWebhook(raw, headers)).toBeNull();
  });

  it("maps payment.failed", () => {
    const { raw, headers } = signed({
      event: "payment.failed",
      payload: { payment: { entity: { id: "pay_F1", order_id: "order_O1", amount: 249900, notes: [] } } },
    });
    expect(make().parseWebhook(raw, headers)).toMatchObject({
      type: "payment.failed",
      providerRef: "order_O1",
      paymentRef: "pay_F1",
      orderId: null,
    });
  });

  it("maps refund.processed to the refunded amount and the payment ref", () => {
    const { raw, headers } = signed(
      {
        event: "refund.processed",
        created_at: 1_790_000_100,
        payload: {
          refund: { entity: { id: "rfnd_R1", payment_id: "pay_P1", amount: 50000 } },
          payment: { entity: { id: "pay_P1", order_id: "order_O1", amount: 249900, notes: [] } },
        },
      },
      "evt_refund_1",
    );
    expect(make().parseWebhook(raw, headers)).toMatchObject({
      eventId: "evt_refund_1",
      type: "refund.processed",
      paymentRef: "pay_P1",
      providerRef: "order_O1",
      amountPaise: 50000,
    });
  });

  it("falls back to a stable event id if the header is missing, so replays still match", () => {
    const raw = JSON.stringify(ORDER_PAID);
    const headers = { "x-razorpay-signature": hmac(WEBHOOK_SECRET, raw) };
    expect(make().parseWebhook(raw, headers)?.eventId).toBe("order.paid:pay_P1");
  });
});

describe("razorpay dashboardUrl", () => {
  it("links the payment, or the gateway order when there is no payment yet", () => {
    const p = make();
    expect(p.dashboardUrl({ paymentRef: "pay_P1abc", providerRef: "order_O1" })).toBe(
      "https://dashboard.razorpay.com/app/payments/pay_P1abc",
    );
    expect(p.dashboardUrl({ paymentRef: null, providerRef: "order_O1" })).toBe(
      "https://dashboard.razorpay.com/app/orders/order_O1",
    );
  });

  it("gives no link for missing or odd-looking ids (they end up in an href)", () => {
    const p = make();
    expect(p.dashboardUrl({ paymentRef: null, providerRef: null })).toBeNull();
    expect(p.dashboardUrl({ paymentRef: "pay_x/../../evil", providerRef: "javascript:alert(1)" })).toBeNull();
    expect(p.dashboardUrl({ paymentRef: "order_O1", providerRef: null })).toBeNull();
  });
});

/** Amounts are integer paise, never floats. */
export type PaymentEventType = "payment.succeeded" | "payment.failed" | "refund.processed";

export interface PaymentEvent {
  /** Unique per delivery at the gateway; used to ignore repeated webhooks. */
  eventId: string;
  type: PaymentEventType;
  /** The gateway's order id (`provider_ref`). May be null on a refund: match those on `paymentRef`. */
  providerRef: string | null;
  /** The gateway's payment id (`payment_ref`). */
  paymentRef: string;
  /** Our own order id, echoed back from the order's notes. Null when the gateway did not send it. */
  orderId: string | null;
  /** The amount paid, or for `refund.processed` the amount refunded. */
  amountPaise: number;
  occurredAt: Date;
}

/**
 * The buyer's own details, filled in on the hosted checkout so they type nothing again (D101). PII: it goes only to that
 * buyer's browser and the hosted page, never to the gateway's order API, its notes, or our logs. `contact` is E.164.
 */
export type CheckoutPrefill = { name: string; email: string; contact: string | null };

/**
 * What the browser needs to open the hosted checkout. Only `client.ts` reads the provider-specific fields. It carries
 * the public key id (never a secret). The adapters never set `prefill`: commerce adds the buyer's details afterwards.
 */
export type CheckoutParams = (
  | {
      provider: "razorpay";
      keyId: string;
      providerOrderId: string;
      amountPaise: number;
      currency: "INR";
      name: string;
      description: string;
    }
  | {
      provider: "fake";
      providerOrderId: string;
      amountPaise: number;
      currency: "INR";
      name: string;
      description: string;
    }
) & { prefill?: CheckoutPrefill };

export type PaymentStatus = "created" | "paid" | "failed" | "refunded";

export interface PaymentsProvider {
  createOrder(input: {
    orderId: string;
    amountPaise: number;
    currency: "INR";
    /** Shown on the hosted checkout page. Product title only, never personal data. */
    description: string;
    /** Echoed back in webhooks. Our order id only, never PII. */
    notes: { orderId: string };
  }): Promise<{ providerRef: string; checkout: CheckoutParams }>;
  /**
   * Checks the signature the hosted checkout hands the browser after a successful payment. True only when it was made
   * with our secret for exactly this gateway order and payment.
   */
  verifyCheckout(input: { providerRef: string; paymentRef: string; signature: string }): boolean;
  /** Verifies the signature and maps the payload to our event. Throws if the signature is invalid; null = ignore. */
  parseWebhook(rawBody: string, headers: Record<string, string | undefined>): PaymentEvent | null;
  getStatus(providerRef: string): Promise<PaymentStatus>;
  /** Refunds a payment (by its payment ref). Unused in Phase 1: refunds are issued from the gateway dashboard. */
  refund(paymentRef: string, amountPaise: number): Promise<{ refundRef: string }>;
  /**
   * Where an admin opens this payment in the gateway's own dashboard (D104): the payment when there is one, else the
   * gateway order. Null when the gateway has no dashboard (fake) or the refs do not look like the gateway's ids.
   */
  dashboardUrl(refs: { paymentRef: string | null; providerRef: string | null }): string | null;
}

/** Thrown by `parseWebhook` for a missing or wrong signature, so callers can tell it from a bug. */
export class InvalidSignatureError extends Error {
  constructor() {
    super("Invalid webhook signature");
    this.name = "InvalidSignatureError";
  }
}

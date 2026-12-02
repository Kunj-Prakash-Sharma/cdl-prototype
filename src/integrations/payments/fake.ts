import { brand } from "@/config/brand";
import { FAKE_VALID_SIGNATURE } from "./fake-signature";
import { InvalidSignatureError, type PaymentEvent, type PaymentsProvider } from "./types";

// Dev/test only (refused in production by pickAdapter). A webhook is "signed" when it carries the header
// `x-fake-signature: valid`; a checkout is "signed" when its signature is FAKE_VALID_SIGNATURE.
export const fakePayments: PaymentsProvider = {
  async createOrder({ orderId, amountPaise, currency, description }) {
    const providerRef = `order_fake${orderId.replace(/-/g, "").slice(0, 20)}`;
    return {
      providerRef,
      checkout: {
        provider: "fake",
        providerOrderId: providerRef,
        amountPaise,
        currency,
        name: brand.name,
        description,
      },
    };
  },
  verifyCheckout({ signature }) {
    return signature === FAKE_VALID_SIGNATURE;
  },
  parseWebhook(rawBody, headers) {
    if (headers["x-fake-signature"] !== "valid") throw new InvalidSignatureError();
    const body = JSON.parse(rawBody) as Omit<PaymentEvent, "occurredAt"> & { occurredAt?: string };
    return { ...body, occurredAt: body.occurredAt ? new Date(body.occurredAt) : new Date() };
  },
  async getStatus() {
    return "created";
  },
  async refund(paymentRef) {
    return { refundRef: `fake_refund_${paymentRef}` };
  },
  dashboardUrl() {
    return null; // no dashboard for the fake gateway
  },
};

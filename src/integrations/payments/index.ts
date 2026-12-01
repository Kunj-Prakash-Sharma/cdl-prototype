import { env } from "@/lib/env";
import { pickAdapter } from "../pick";
import { fakePayments } from "./fake";
import { createRazorpayPayments } from "./razorpay";
import type { PaymentsProvider } from "./types";

export type {
  CheckoutParams,
  CheckoutPrefill,
  PaymentEvent,
  PaymentEventType,
  PaymentStatus,
  PaymentsProvider,
} from "./types";
export { InvalidSignatureError } from "./types";
// Browser side: `openCheckout` lives in ./client (a "use client" file); import it from "@/integrations/payments/client".
export const payments: PaymentsProvider = pickAdapter(
  "payments",
  env.PAYMENTS_PROVIDER,
  {
    fake: () => fakePayments,
    // The env schema makes all three keys required when the provider is razorpay.
    razorpay: () =>
      createRazorpayPayments({
        keyId: env.RAZORPAY_KEY_ID!,
        keySecret: env.RAZORPAY_KEY_SECRET!,
        webhookSecret: env.RAZORPAY_WEBHOOK_SECRET!,
      }),
  },
  env.NODE_ENV,
);

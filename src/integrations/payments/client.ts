"use client";

// Browser side of the payments integration: the only browser code that knows the vendor. It opens the hosted checkout
// (D92): card, UPI and bank details are typed on the gateway's own page. The buyer's verified phone, email and name are
// prefilled (D101), with phone and email read-only, so the paying number and receipt address match our records.
import { FAKE_VALID_SIGNATURE } from "./fake-signature";
import type { CheckoutParams, CheckoutPrefill } from "./types";

export type { CheckoutParams } from "./types";

export type CheckoutOutcome =
  | { status: "success"; providerRef: string; paymentRef: string; signature: string }
  | { status: "dismissed" }
  | { status: "failed" };

const RAZORPAY_SCRIPT = "https://checkout.razorpay.com/v1/checkout.js";

type RazorpaySuccess = { razorpay_order_id: string; razorpay_payment_id: string; razorpay_signature: string };
type RazorpayInstance = { open(): void; on(event: "payment.failed", handler: () => void): void };
type RazorpayConstructor = new (options: {
  key: string;
  order_id: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  prefill?: { name?: string; email?: string; contact?: string };
  readonly?: { contact?: boolean; email?: boolean; name?: boolean };
  handler: (response: RazorpaySuccess) => void;
  modal: { ondismiss: () => void };
}) => RazorpayInstance;

let scriptLoading: Promise<RazorpayConstructor> | undefined;

/** Loads Razorpay's checkout script once per page. A failed load can be retried on the next Pay. */
function loadRazorpay(): Promise<RazorpayConstructor> {
  const ready = () => (window as unknown as { Razorpay?: RazorpayConstructor }).Razorpay;
  const existing = ready();
  if (existing) return Promise.resolve(existing);
  scriptLoading ??= new Promise<RazorpayConstructor>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = RAZORPAY_SCRIPT;
    script.async = true;
    script.onload = () => {
      const ctor = ready();
      if (ctor) resolve(ctor);
      else reject(new Error("checkout script loaded without Razorpay"));
    };
    script.onerror = () => reject(new Error("checkout script failed to load"));
    document.head.append(script);
  }).catch((err: unknown) => {
    scriptLoading = undefined;
    throw err;
  });
  return scriptLoading;
}

/**
 * Razorpay's prefill options (D101). A field is locked only when we actually fill it, so the learner is never stuck with
 * an empty read-only box.
 */
export function razorpayPrefill(prefill: CheckoutPrefill | undefined) {
  if (!prefill) return {};
  const contact = prefill.contact ?? undefined;
  return {
    prefill: { name: prefill.name || undefined, email: prefill.email || undefined, contact },
    readonly: { contact: Boolean(contact), email: Boolean(prefill.email) },
  };
}

/** A random payment ref for the fake adapter, in the same shape as a real one. */
function fakePaymentRef(): string {
  return `pay_fake${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
}

/**
 * Opens the hosted checkout for an order made by `startCheckoutAction`. Resolves (never rejects) once the learner pays,
 * closes the popup, or the payment fails. A success still has to be confirmed on the server.
 */
export async function openCheckout(params: CheckoutParams): Promise<CheckoutOutcome> {
  if (params.provider === "fake") {
    return {
      status: "success",
      providerRef: params.providerOrderId,
      paymentRef: fakePaymentRef(),
      signature: FAKE_VALID_SIGNATURE,
    };
  }

  let Razorpay: RazorpayConstructor;
  try {
    Razorpay = await loadRazorpay();
  } catch {
    return { status: "failed" };
  }

  return new Promise<CheckoutOutcome>((resolve) => {
    let failed = false;
    const checkout = new Razorpay({
      key: params.keyId,
      order_id: params.providerOrderId,
      amount: params.amountPaise,
      currency: params.currency,
      name: params.name,
      description: params.description,
      ...razorpayPrefill(params.prefill),
      handler: (response) =>
        resolve({
          status: "success",
          providerRef: response.razorpay_order_id,
          paymentRef: response.razorpay_payment_id,
          signature: response.razorpay_signature,
        }),
      // Razorpay lets the learner retry inside its popup after a failure, so a failure is reported only when they close it.
      modal: { ondismiss: () => resolve(failed ? { status: "failed" } : { status: "dismissed" }) },
    });
    checkout.on("payment.failed", () => {
      failed = true;
    });
    checkout.open();
  });
}

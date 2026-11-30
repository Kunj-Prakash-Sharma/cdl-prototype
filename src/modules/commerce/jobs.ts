// The purchase receipt email (D55). Runs in the worker (pg-boss) after an order is paid; a send that throws is retried by
// the queue, and `receipt_sent_at` stops a retry from sending twice.
// PII rule: the email address is read live through auth's service and never logged; logs carry the order id only.
import { z } from "zod";
import { email, type EmailProvider } from "@/integrations/email";
import { logger } from "@/lib/logger";
import { getLearnerContactEmail } from "@/modules/auth/service";
import * as repo from "./repo";

export const RECEIPT_JOB = "commerce.receipt";

const payloadSchema = z.object({ orderId: z.string().uuid() });

export type ReceiptDeps = {
  getEmail: (userId: string) => Promise<string | null>;
  send: EmailProvider["send"];
  now?: () => Date;
};

export async function sendReceipt(payload: unknown, deps: ReceiptDeps): Promise<void> {
  const parsed = payloadSchema.safeParse(payload);
  if (!parsed.success) {
    // A malformed job can never become valid: drop it (retrying would loop forever).
    logger.error("receipt job has a bad payload");
    return;
  }
  const order = await repo.getOrder(parsed.data.orderId);
  if (!order) {
    logger.warn("receipt: order no longer exists", { orderId: parsed.data.orderId });
    return;
  }
  if (order.status !== "paid" || order.receiptSentAt) return;
  const now = (deps.now ?? (() => new Date()))();

  const to = await deps.getEmail(order.userId);
  if (!to) {
    await repo.markReceiptSent(order.id, now);
    logger.info("receipt_skipped_no_email", { orderId: order.id });
    return;
  }

  try {
    await deps.send("receipt", to, {
      orderId: order.id,
      items: [{ title: order.productTitle, amountPaise: order.amountPaise }],
      totalPaise: order.amountPaise,
    });
  } catch (err) {
    // The error text may name the recipient, so only the order id is logged. The queue retries.
    logger.error("receipt email failed", { orderId: order.id, errorName: err instanceof Error ? err.name : "unknown" });
    throw err;
  }
  await repo.markReceiptSent(order.id, now);
}

/** The handler the worker registers (worker/handlers.ts). */
export const receiptHandler = (payload: unknown) =>
  sendReceipt(payload, { getEmail: getLearnerContactEmail, send: email.send.bind(email) });

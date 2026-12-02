import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/lib/db";
import { sendReceipt } from "@/modules/commerce/jobs";
import { orders } from "@/modules/commerce/schema";
import { RECEIPT_JOB } from "@/modules/commerce/service";
import { handlers, schedules } from "./handlers";

describe("worker jobs", () => {
  it("has a handler for every scheduled job, and every schedule is a 5-field cron", () => {
    for (const [job, cron] of Object.entries(schedules)) {
      expect(handlers[job], `no handler for scheduled job ${job}`).toBeTypeOf("function");
      expect(cron.trim().split(/\s+/)).toHaveLength(5);
    }
  });

  it("registers the receipt job", () => {
    expect(handlers[RECEIPT_JOB]).toBeTypeOf("function");
  });
});

describe("commerce receipt job", () => {
  const USER = "receipt-test-user";
  const cleanup = async () => {
    await db.execute(sql`delete from orders where user_id = ${USER}`);
    await db.execute(sql`delete from auth_user where id = ${USER}`);
  };
  beforeEach(async () => {
    await cleanup();
    await db.execute(sql`insert into auth_user (id, name, email) values (${USER}, '', 'receipt-test@phone.invalid')`);
  });
  afterAll(cleanup);

  async function paidOrder(status: "paid" | "created" = "paid") {
    const [order] = await db
      .insert(orders)
      .values({
        userId: USER,
        productKind: "course",
        productSlug: "python-for-beginners",
        productTitle: "Python Programming for Beginners",
        courseSlugs: ["python-for-beginners"],
        pricePaise: 199900,
        amountPaise: 199900,
        status,
        provider: "fake",
        providerRef: `order_receipt${Date.now()}`,
      })
      .returning();
    return order!;
  }
  const sentAt = async (id: string) => (await db.select().from(orders).where(eq(orders.id, id)))[0]!.receiptSentAt;

  it("sends the receipt once, with the item and total, and a second run sends nothing", async () => {
    const order = await paidOrder();
    const send = vi.fn(async () => {});
    const deps = { getEmail: async () => "learner@example.com", send };
    await sendReceipt({ orderId: order.id }, deps);
    await sendReceipt({ orderId: order.id }, deps);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith("receipt", "learner@example.com", {
      orderId: order.id,
      items: [{ title: "Python Programming for Beginners", amountPaise: 199900 }],
      totalPaise: 199900,
    });
    expect(await sentAt(order.id)).not.toBeNull();
  });

  it("skips and marks the order when the learner has no contact email", async () => {
    const order = await paidOrder();
    const send = vi.fn(async () => {});
    await sendReceipt({ orderId: order.id }, { getEmail: async () => null, send });
    expect(send).not.toHaveBeenCalled();
    expect(await sentAt(order.id)).not.toBeNull();
  });

  it("does not mark the order when the send fails, so the queue retries it", async () => {
    const order = await paidOrder();
    const send = vi.fn(async () => {
      throw new Error("smtp down");
    });
    await expect(sendReceipt({ orderId: order.id }, { getEmail: async () => "a@example.com", send })).rejects.toThrow();
    expect(await sentAt(order.id)).toBeNull();
  });

  it("sends nothing for an order that is not paid, or a bad payload", async () => {
    const order = await paidOrder("created");
    const send = vi.fn(async () => {});
    await sendReceipt({ orderId: order.id }, { getEmail: async () => "a@example.com", send });
    await sendReceipt({ orderId: "not-a-uuid" }, { getEmail: async () => "a@example.com", send });
    expect(send).not.toHaveBeenCalled();
  });
});

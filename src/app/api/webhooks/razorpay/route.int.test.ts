// Integration test: the webhook route with the fake payments adapter (header `x-fake-signature: valid`) and the real
// commerce service on the test database. The queue is in memory so no pg-boss starts. Run with: npm run test:int
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/queue", async () => {
  const { FakeQueue } = await import("@/integrations/queue/fake");
  return { queue: new FakeQueue() };
});

const { db } = await import("@/lib/db");
const { orders, entitlements } = await import("@/modules/commerce/schema");
const { startCheckout } = await import("@/modules/commerce/service");
const { POST } = await import("./route");

const USER = "webhook-route-test-user";
const cleanup = async () => {
  await db.execute(sql`delete from entitlements where user_id = ${USER}`);
  await db.execute(sql`delete from orders where user_id = ${USER}`);
  await db.execute(sql`delete from payment_events where event_id like 'evt_route_%'`);
  await db.execute(sql`delete from auth_user where id = ${USER}`);
};
beforeEach(async () => {
  await cleanup();
  // A name and a contact email: the checkout needs both (D101).
  await db.execute(
    sql`insert into auth_user (id, name, email, "contactEmail") values (${USER}, 'Webhook Buyer', 'webhook-route@phone.invalid', 'buyer@example.com')`,
  );
});
afterAll(cleanup);

const post = (body: object, signature = "valid") =>
  POST(
    new Request("http://localhost/api/webhooks/razorpay", {
      method: "POST",
      headers: { "content-type": "application/json", "x-fake-signature": signature },
      body: JSON.stringify(body),
    }),
  );

describe("POST /api/webhooks/razorpay", () => {
  it("refuses a bad signature with 400 and changes nothing", async () => {
    const res = await post({ eventId: "evt_route_bad", type: "payment.succeeded" }, "forged");
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ code: "invalid_signature" });
  });

  it("pays the order on a valid event, and a replay returns 200 with no change", async () => {
    const started = await startCheckout(USER, { kind: "course", slug: "python-for-beginners" });
    if (!started.ok) throw new Error(started.code);
    const event = {
      eventId: "evt_route_1",
      type: "payment.succeeded",
      providerRef: started.checkout.providerOrderId,
      paymentRef: "pay_route01",
      orderId: started.orderId,
      amountPaise: 399900,
    };
    const first = await post(event);
    expect(first.status).toBe(200);
    const [order] = await db.select().from(orders).where(eq(orders.id, started.orderId));
    expect(order!.status).toBe("paid");

    const replay = await post(event);
    expect(replay.status).toBe(200);
    expect(await db.select().from(entitlements).where(eq(entitlements.orderId, started.orderId))).toHaveLength(1);
    const [after] = await db.select().from(orders).where(eq(orders.id, started.orderId));
    expect(after!.updatedAt.getTime()).toBe(order!.updatedAt.getTime());
  });

  it("fails, then pays (UPI retry), then a full refund takes the access away; a replayed refund changes nothing", async () => {
    const started = await startCheckout(USER, { kind: "course", slug: "python-for-beginners" });
    if (!started.ok) throw new Error(started.code);
    const base = { providerRef: started.checkout.providerOrderId, orderId: started.orderId, amountPaise: 399900 };
    const order = async () => (await db.select().from(orders).where(eq(orders.id, started.orderId)))[0]!;
    const active = async () =>
      (await db.select().from(entitlements).where(eq(entitlements.orderId, started.orderId))).filter(
        (e) => e.revokedAt == null,
      );

    const failed = await post({ ...base, eventId: "evt_route_f1", type: "payment.failed", paymentRef: "pay_routeF1" });
    expect(failed.status).toBe(200);
    expect((await order()).status).toBe("failed");

    const paid = await post({ ...base, eventId: "evt_route_p1", type: "payment.succeeded", paymentRef: "pay_routeP1" });
    expect(paid.status).toBe(200);
    expect((await order()).status).toBe("paid");
    expect(await active()).toHaveLength(1);

    const refund = { ...base, eventId: "evt_route_r1", type: "refund.processed", paymentRef: "pay_routeP1" };
    expect((await post(refund)).status).toBe(200);
    expect((await order()).status).toBe("refunded");
    expect(await active()).toHaveLength(0);

    expect((await post(refund)).status).toBe(200);
    expect((await order()).refundedPaise).toBe(399900);
  });

  it("acknowledges an event for an unknown order with 200", async () => {
    const res = await post({
      eventId: "evt_route_unknown",
      type: "payment.succeeded",
      providerRef: "order_nobody123",
      paymentRef: "pay_nobody1",
      orderId: null,
      amountPaise: 100,
    });
    expect(res.status).toBe(200);
  });
});

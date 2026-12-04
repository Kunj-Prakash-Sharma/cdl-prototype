// Integration test: real commerce service + real Postgres (the `self_test` database; see tests/support).
// The gateway, queue and analytics are injected fakes, so only the database is real. Run with: npm run test:int
import { eq, like, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fakePayments } from "@/integrations/payments/fake";
import { FAKE_VALID_SIGNATURE } from "@/integrations/payments/fake-signature";
import type { PaymentEvent } from "@/integrations/payments";
import { db } from "@/lib/db";
import { BUNDLES } from "@/modules/catalog/courses";
import { coupons, entitlements, orders, paymentEvents } from "./schema";
import {
  applyPaymentEvent,
  cancelCheckout,
  confirmCheckout,
  createCoupon,
  listCoupons,
  getOrderStatus,
  grantAccess,
  hasAccess,
  listOrdersForAdmin,
  listAccess,
  offerFor,
  ownedCourseSlugs,
  previewCheckout,
  revokeAccess,
  setCouponActive,
  startCheckout,
  type CommerceDeps,
} from "./service";

const COURSE = "python-for-beginners"; // ₹3,999
const BUNDLE = BUNDLES.find((b) => b.courseSlugs.includes(COURSE))!;
const NOW = new Date("2026-12-01T10:00:00Z");
const ADMIN = { role: "admin" as const, userId: "commerce-test-admin" };

let counter = 0;
/** A learner with a name and a contact email (the checkout needs both, D101); `bare` leaves both empty. */
async function makeUser(opts: { bare?: boolean; phone?: string } = {}): Promise<string> {
  const id = `commerce-test-${Date.now()}-${counter++}`;
  const name = opts.bare ? "" : "Asha Verma";
  const contactEmail = opts.bare ? null : "asha@example.com";
  await db.execute(
    sql`insert into auth_user (id, name, email, "contactEmail", "phoneNumber") values (${id}, ${name}, ${id + "@phone.invalid"}, ${contactEmail}, ${opts.phone ?? null})`,
  );
  return id;
}

function makeDeps(over: Partial<CommerceDeps> = {}) {
  const enqueued: { job: string; payload: object }[] = [];
  const deps: Partial<CommerceDeps> = {
    payments: fakePayments,
    provider: "fake",
    enqueue: async (job, payload) => {
      enqueued.push({ job, payload });
    },
    track: vi.fn(),
    now: () => NOW,
    ...over,
  };
  return { deps, enqueued };
}

const ok = <T extends { ok: boolean }>(res: T) => {
  if (!res.ok) throw new Error(`expected ok, got ${JSON.stringify(res)}`);
  return res as Extract<T, { ok: true }>;
};

let couponCounter = 0;
async function makeCoupon(over: Partial<Parameters<typeof createCoupon>[1]> = {}) {
  const res = await createCoupon(
    ADMIN,
    {
      code: `TEST${Date.now() % 1_000_000}${couponCounter++}`,
      kind: "percent",
      value: 10,
      product: null,
      endsAt: new Date("2027-01-01T00:00:00Z"),
      maxUses: null,
      ...over,
    },
    NOW,
  );
  return ok(res).coupon;
}

/** Starts a checkout and confirms it as the browser would after a successful popup. */
async function buy(userId: string, input: Parameters<typeof startCheckout>[1], deps: Partial<CommerceDeps>) {
  const started = ok(await startCheckout(userId, input, deps));
  const providerRef = started.checkout.providerOrderId;
  const paymentRef = `pay_test${counter++}`;
  const confirmed = await confirmCheckout(
    userId,
    { orderId: started.orderId, providerRef, paymentRef, signature: FAKE_VALID_SIGNATURE },
    deps,
  );
  return { started, providerRef, paymentRef, confirmed };
}

const orderRow = async (id: string) => (await db.select().from(orders).where(eq(orders.id, id)))[0]!;
const entitlementRows = (orderId: string) => db.select().from(entitlements).where(eq(entitlements.orderId, orderId));

let eventCounter = 0;
const event = (over: Partial<PaymentEvent>): PaymentEvent => ({
  eventId: `evt_test_${Date.now()}_${eventCounter++}`,
  type: "payment.succeeded",
  providerRef: null,
  paymentRef: `pay_evt${eventCounter}`,
  orderId: null,
  amountPaise: 0,
  occurredAt: NOW,
  ...over,
});

async function cleanup() {
  // Orders restrict user deletion (financial record), so they go first.
  await db.execute(sql`delete from entitlements where user_id like 'commerce-test-%'`);
  await db.execute(sql`delete from orders where user_id like 'commerce-test-%'`);
  await db.execute(sql`delete from auth_user where id like 'commerce-test-%'`);
  await db.delete(coupons).where(like(coupons.code, "TEST%"));
  await db.delete(paymentEvents).where(like(paymentEvents.eventId, "evt_test_%"));
}
beforeEach(async () => {
  await cleanup();
  await db.execute(
    sql`insert into auth_user (id, name, email, role) values (${ADMIN.userId}, '', 'commerce-test-admin@phone.invalid', 'admin')`,
  );
});
afterAll(cleanup);

describe("checkout and confirm", () => {
  it("pays, grants one entitlement per course, counts the coupon and queues one receipt; a second confirm adds nothing", async () => {
    const user = await makeUser();
    const coupon = await makeCoupon({ value: 10 });
    const { deps, enqueued } = makeDeps();
    const { started, providerRef, paymentRef, confirmed } = await buy(
      user,
      { kind: "bundle", slug: BUNDLE.slug, couponCode: coupon.code.toLowerCase() },
      deps,
    );
    expect(ok(confirmed).status).toBe("paid");

    const order = await orderRow(started.orderId);
    expect(order).toMatchObject({ status: "paid", paymentRef, couponCode: coupon.code, provider: "fake", providerRef });
    expect(order.amountPaise).toBe(BUNDLE.price * 100 - Math.floor((BUNDLE.price * 100 * 10) / 100));
    expect((await entitlementRows(order.id)).map((e) => e.courseSlug).sort()).toEqual([...BUNDLE.courseSlugs].sort());
    expect((await db.select().from(coupons).where(eq(coupons.id, coupon.id)))[0]!.usedCount).toBe(1);
    expect(enqueued).toEqual([{ job: "commerce.receipt", payload: { orderId: order.id } }]);
    expect(await ownedCourseSlugs(user)).toEqual([...BUNDLE.courseSlugs].sort());

    const again = await confirmCheckout(
      user,
      { orderId: order.id, providerRef, paymentRef, signature: FAKE_VALID_SIGNATURE },
      deps,
    );
    expect(ok(again).status).toBe("paid");
    expect(await entitlementRows(order.id)).toHaveLength(BUNDLE.courseSlugs.length);
    expect((await db.select().from(coupons).where(eq(coupons.id, coupon.id)))[0]!.usedCount).toBe(1);
    expect(enqueued).toHaveLength(1);
  });

  it("never takes a price from the input: the amount is the catalog price", async () => {
    const user = await makeUser();
    const { deps } = makeDeps();
    const started = ok(await startCheckout(user, { kind: "course", slug: COURSE, amountPaise: 100 } as never, deps));
    expect((await orderRow(started.orderId)).amountPaise).toBe(399900);
    expect(started.checkout.amountPaise).toBe(399900);
  });

  it("lets exactly one of a racing browser confirm and webhook through: one entitlement set, one job", async () => {
    const user = await makeUser();
    const { deps, enqueued } = makeDeps();
    const started = ok(await startCheckout(user, { kind: "course", slug: COURSE }, deps));
    const providerRef = started.checkout.providerOrderId;
    const paymentRef = "pay_race01";
    await Promise.all([
      confirmCheckout(
        user,
        { orderId: started.orderId, providerRef, paymentRef, signature: FAKE_VALID_SIGNATURE },
        deps,
      ),
      applyPaymentEvent(event({ providerRef, paymentRef, amountPaise: 399900 }), deps),
    ]);
    expect((await orderRow(started.orderId)).status).toBe("paid");
    expect(await entitlementRows(started.orderId)).toHaveLength(1);
    expect(enqueued).toHaveLength(1);
  });

  it("polls the learner's own order status only", async () => {
    const user = await makeUser();
    const other = await makeUser();
    const { deps } = makeDeps();
    const started = ok(await startCheckout(user, { kind: "course", slug: COURSE }, deps));
    expect(ok(await getOrderStatus(user, started.orderId)).status).toBe("created");
    expect(await getOrderStatus(other, started.orderId)).toEqual({ ok: false, code: "not_found" });
  });
});

describe("buyer details (D101)", () => {
  it("refuses to start a payment without a name or an email, and makes no order", async () => {
    const { deps } = makeDeps();
    const bare = await makeUser({ bare: true });
    expect(await startCheckout(bare, { kind: "course", slug: COURSE }, deps)).toEqual({
      ok: false,
      code: "details_required",
    });
    const noEmail = await makeUser();
    await db.execute(sql`update auth_user set "contactEmail" = null where id = ${noEmail}`);
    expect(await startCheckout(noEmail, { kind: "course", slug: COURSE }, deps)).toEqual({
      ok: false,
      code: "details_required",
    });
    const made = await db
      .select()
      .from(orders)
      .where(sql`${orders.userId} in (${bare}, ${noEmail})`);
    expect(made).toHaveLength(0);
  });

  it("prefills the hosted checkout with the buyer's name, email and phone, never the gateway notes", async () => {
    const phone = `+9199${String(Date.now()).slice(-8)}`;
    const user = await makeUser({ phone });
    const createOrder = vi.spyOn(fakePayments, "createOrder");
    const { deps } = makeDeps();
    const started = ok(await startCheckout(user, { kind: "course", slug: COURSE }, deps));
    expect(started.checkout.prefill).toEqual({ name: "Asha Verma", email: "asha@example.com", contact: phone });
    expect(JSON.stringify(createOrder.mock.calls)).not.toContain("asha@example.com");
    createOrder.mockRestore();
  });

  it("the preview returns the buyer's own details, empty when not given yet", async () => {
    const { deps } = makeDeps();
    const user = await makeUser();
    expect(ok(await previewCheckout(user, { kind: "course", slug: COURSE }, deps)).buyer).toEqual({
      name: "Asha Verma",
      email: "asha@example.com",
    });
    const bare = await makeUser({ bare: true });
    expect(ok(await previewCheckout(bare, { kind: "course", slug: COURSE }, deps)).buyer).toEqual({
      name: "",
      email: null,
    });
  });

  it("previews the price for a logged-out visitor (D102): no buyer, nothing owned, the offer and coupons still work", async () => {
    const { deps } = makeDeps();
    const coupon = await makeCoupon({ value: 10 });
    const plain = ok(await previewCheckout(null, { kind: "course", slug: COURSE }, deps));
    expect(plain.buyer).toBeNull();
    expect(plain.ownedSlugs).toEqual([]);
    expect(plain.price.discountPaise).toBe(0);
    const discounted = ok(await previewCheckout(null, { kind: "course", slug: COURSE, couponCode: coupon.code }, deps));
    expect(discounted.price.discountPaise).toBeGreaterThan(0);
    expect(await previewCheckout(null, { kind: "course", slug: COURSE, couponCode: "NOPE99" }, deps)).toEqual({
      ok: false,
      code: "coupon_invalid",
    });
  });
});

describe("webhook events", () => {
  it("grants access from the webhook alone (tab closed), and ignores the same event id twice", async () => {
    const user = await makeUser();
    const { deps, enqueued } = makeDeps();
    const started = ok(await startCheckout(user, { kind: "course", slug: COURSE }, deps));
    const paid = event({
      providerRef: started.checkout.providerOrderId,
      paymentRef: "pay_hook01",
      amountPaise: 399900,
    });
    await applyPaymentEvent(paid, deps);
    expect(await hasAccess(user, COURSE)).toBe(true);

    // Replay after a refund: the stale success must not grant again.
    await applyPaymentEvent(event({ type: "refund.processed", paymentRef: "pay_hook01", amountPaise: 399900 }), deps);
    await applyPaymentEvent(paid, deps);
    expect((await orderRow(started.orderId)).status).toBe("refunded");
    expect(await hasAccess(user, COURSE)).toBe(false);
    expect(enqueued).toHaveLength(1);
  });

  it("grants nothing when the amount does not match the order", async () => {
    const user = await makeUser();
    const { deps } = makeDeps();
    const started = ok(await startCheckout(user, { kind: "course", slug: COURSE }, deps));
    await applyPaymentEvent(
      event({ providerRef: started.checkout.providerOrderId, paymentRef: "pay_short1", amountPaise: 100 }),
      deps,
    );
    expect((await orderRow(started.orderId)).status).toBe("created");
    expect(await hasAccess(user, COURSE)).toBe(false);
  });

  it("lets a later success win over an earlier failure (UPI retry)", async () => {
    const user = await makeUser();
    const { deps } = makeDeps();
    const started = ok(await startCheckout(user, { kind: "course", slug: COURSE }, deps));
    const providerRef = started.checkout.providerOrderId;
    await applyPaymentEvent(
      event({ type: "payment.failed", providerRef, paymentRef: "pay_fail01", amountPaise: 399900 }),
      deps,
    );
    expect((await orderRow(started.orderId)).status).toBe("failed");
    await applyPaymentEvent(event({ providerRef, paymentRef: "pay_ok0001", amountPaise: 399900 }), deps);
    expect((await orderRow(started.orderId)).status).toBe("paid");

    // A late failure never takes a paid order back.
    await applyPaymentEvent(
      event({ type: "payment.failed", providerRef, paymentRef: "pay_fail02", amountPaise: 399900 }),
      deps,
    );
    expect((await orderRow(started.orderId)).status).toBe("paid");
  });
});

describe("ownership", () => {
  it("refuses a confirm from another user, a wrong gateway order and a bad signature", async () => {
    const user = await makeUser();
    const other = await makeUser();
    const { deps } = makeDeps();
    const started = ok(await startCheckout(user, { kind: "course", slug: COURSE }, deps));
    const providerRef = started.checkout.providerOrderId;
    const base = { orderId: started.orderId, providerRef, paymentRef: "pay_forge1", signature: FAKE_VALID_SIGNATURE };
    expect(await confirmCheckout(other, base, deps)).toEqual({ ok: false, code: "not_found" });
    expect(await confirmCheckout(user, { ...base, providerRef: "order_other123" }, deps)).toEqual({
      ok: false,
      code: "not_found",
    });
    expect(await confirmCheckout(user, { ...base, signature: "0".repeat(64) }, deps)).toEqual({
      ok: false,
      code: "invalid_signature",
    });
    expect((await orderRow(started.orderId)).status).toBe("created");
    expect(await hasAccess(user, COURSE)).toBe(false);
  });

  it("refuses a single course already owned, but allows a bundle that overlaps it and says what is owned", async () => {
    const user = await makeUser();
    const { deps } = makeDeps();
    await buy(user, { kind: "course", slug: COURSE }, deps);
    expect(await startCheckout(user, { kind: "course", slug: COURSE }, deps)).toEqual({
      ok: false,
      code: "already_owned",
    });
    const preview = ok(await previewCheckout(user, { kind: "bundle", slug: BUNDLE.slug }, deps));
    expect(preview.ownedSlugs).toEqual([COURSE]);
    expect(preview.price.amountPaise).toBe(BUNDLE.price * 100); // same price (D99)
    expect(preview.product.courses.map((c) => c.slug)).toEqual(BUNDLE.courseSlugs);
    ok(await startCheckout(user, { kind: "bundle", slug: BUNDLE.slug }, deps));
  });

  it("refuses an unknown product", async () => {
    const user = await makeUser();
    const { deps } = makeDeps();
    expect(await startCheckout(user, { kind: "course", slug: "no-such-course" }, deps)).toEqual({
      ok: false,
      code: "not_found",
    });
  });
});

describe("refunds", () => {
  it("a full refund revokes this order's access, while access from another order stays", async () => {
    const user = await makeUser();
    const { deps } = makeDeps();
    const single = await buy(user, { kind: "course", slug: COURSE }, deps);
    const bundle = await buy(user, { kind: "bundle", slug: BUNDLE.slug }, deps);
    const bundleOrder = await orderRow(bundle.started.orderId);

    await applyPaymentEvent(
      event({ type: "refund.processed", paymentRef: bundle.paymentRef, amountPaise: bundleOrder.amountPaise }),
      deps,
    );
    expect((await orderRow(bundleOrder.id)).status).toBe("refunded");
    expect((await entitlementRows(bundleOrder.id)).every((e) => e.revokedAt != null)).toBe(true);
    expect(await hasAccess(user, COURSE)).toBe(true); // still owned through the single purchase
    const other = BUNDLE.courseSlugs.find((s) => s !== COURSE)!;
    expect(await hasAccess(user, other)).toBe(false);
    expect((await orderRow(single.started.orderId)).status).toBe("paid");
  });

  it("refunding the SINGLE order keeps the course the bundle also paid for (the reverse of the case above)", async () => {
    const user = await makeUser();
    const { deps } = makeDeps();
    const single = await buy(user, { kind: "course", slug: COURSE }, deps);
    const bundle = await buy(user, { kind: "bundle", slug: BUNDLE.slug }, deps);
    const singleOrder = await orderRow(single.started.orderId);

    await applyPaymentEvent(
      event({ type: "refund.processed", paymentRef: single.paymentRef, amountPaise: singleOrder.amountPaise }),
      deps,
    );
    expect((await orderRow(singleOrder.id)).status).toBe("refunded");
    // The bundle order holds its own row for the overlapping course, so nothing the learner paid for is lost.
    expect((await entitlementRows(bundle.started.orderId)).every((e) => e.revokedAt == null)).toBe(true);
    for (const slug of BUNDLE.courseSlugs) expect(await hasAccess(user, slug)).toBe(true);
  });

  it("an admin Revoke ends every active row for the course, bought or manual; a manual grant sits beside a purchase", async () => {
    const user = await makeUser();
    const { deps } = makeDeps();
    await buy(user, { kind: "course", slug: COURSE }, deps);
    expect(await grantAccess({ userId: user, courseSlug: COURSE, grantedBy: ADMIN.userId })).toEqual({ ok: true });
    expect(await grantAccess({ userId: user, courseSlug: COURSE, grantedBy: ADMIN.userId })).toEqual({ ok: true });
    const rows = await db.select().from(entitlements).where(eq(entitlements.userId, user));
    expect(rows.filter((r) => r.source === "manual")).toHaveLength(1); // a double grant is still one manual row
    expect(rows.filter((r) => r.source === "purchase")).toHaveLength(1);
    expect(await listAccess(user)).toHaveLength(1); // one row per course for the admin screen
    expect((await listAccess(user))[0]!.source).toBe("purchase");

    await revokeAccess({ userId: user, courseSlug: COURSE });
    expect(await hasAccess(user, COURSE)).toBe(false);
  });

  it("the database refuses a purchase row without an order, and a manual row with one", async () => {
    const user = await makeUser();
    await expect(
      db.insert(entitlements).values({ userId: user, courseSlug: COURSE, source: "purchase" }),
    ).rejects.toThrow();
    const { deps } = makeDeps();
    const bought = await buy(user, { kind: "course", slug: COURSE }, deps);
    await expect(
      db
        .insert(entitlements)
        .values({ userId: user, courseSlug: "other-course", source: "manual", orderId: bought.started.orderId }),
    ).rejects.toThrow();
  });

  it("a partial refund is recorded and access stays; refunds that add up to the full amount revoke", async () => {
    const user = await makeUser();
    const { deps } = makeDeps();
    const { started, paymentRef } = await buy(user, { kind: "course", slug: COURSE }, deps);
    await applyPaymentEvent(event({ type: "refund.processed", paymentRef, amountPaise: 50000 }), deps);
    expect(await orderRow(started.orderId)).toMatchObject({ status: "paid", refundedPaise: 50000 });
    expect(await hasAccess(user, COURSE)).toBe(true);
    await applyPaymentEvent(event({ type: "refund.processed", paymentRef, amountPaise: 349900 }), deps);
    expect((await orderRow(started.orderId)).status).toBe("refunded");
    expect(await hasAccess(user, COURSE)).toBe(false);
  });
});

describe("refunds out of order", () => {
  it("a full refund that beats the payment's webhook is matched by the gateway order, and the late success grants nothing", async () => {
    const user = await makeUser();
    const { deps, enqueued } = makeDeps();
    const started = ok(await startCheckout(user, { kind: "course", slug: COURSE }, deps));
    const providerRef = started.checkout.providerOrderId;
    // Tab closed: no browser confirm, so the order has no payment ref yet when the refund lands.
    await applyPaymentEvent(
      event({ type: "refund.processed", providerRef, paymentRef: "pay_early1", amountPaise: 399900 }),
      deps,
    );
    expect(await orderRow(started.orderId)).toMatchObject({
      status: "refunded",
      paymentRef: "pay_early1",
      refundedPaise: 399900,
    });
    await applyPaymentEvent(event({ providerRef, paymentRef: "pay_early1", amountPaise: 399900 }), deps);
    expect(
      await confirmCheckout(
        user,
        { orderId: started.orderId, providerRef, paymentRef: "pay_early1", signature: FAKE_VALID_SIGNATURE },
        deps,
      ),
    ).toEqual({ ok: true, status: "refunded" });
    expect((await orderRow(started.orderId)).status).toBe("refunded");
    expect(await hasAccess(user, COURSE)).toBe(false);
    expect(await entitlementRows(started.orderId)).toHaveLength(0);
    expect(enqueued).toHaveLength(0);
  });

  it("a partial refund that beats the payment is recorded, and the payment still grants", async () => {
    const user = await makeUser();
    const { deps } = makeDeps();
    const started = ok(await startCheckout(user, { kind: "course", slug: COURSE }, deps));
    const providerRef = started.checkout.providerOrderId;
    await applyPaymentEvent(
      event({ type: "refund.processed", providerRef, paymentRef: "pay_early2", amountPaise: 50000 }),
      deps,
    );
    await applyPaymentEvent(event({ providerRef, paymentRef: "pay_early2", amountPaise: 399900 }), deps);
    expect(await orderRow(started.orderId)).toMatchObject({ status: "paid", refundedPaise: 50000 });
    expect(await hasAccess(user, COURSE)).toBe(true);
  });

  it("a refund of another payment on the same gateway order (late duplicate UPI) leaves the kept payment alone", async () => {
    const user = await makeUser();
    const { deps } = makeDeps();
    const { started, providerRef, paymentRef } = await buy(user, { kind: "course", slug: COURSE }, deps);
    await applyPaymentEvent(
      event({ type: "refund.processed", providerRef, paymentRef: "pay_duplicate1", amountPaise: 399900 }),
      deps,
    );
    expect(await orderRow(started.orderId)).toMatchObject({ status: "paid", paymentRef, refundedPaise: 0 });
    expect(await hasAccess(user, COURSE)).toBe(true);
  });
});

describe("cancel (hosted checkout closed)", () => {
  it("leaves the order open, counts the dismissal while unpaid, and reports a payment that went through anyway", async () => {
    const user = await makeUser();
    const other = await makeUser();
    const { deps } = makeDeps();
    const track = deps.track as ReturnType<typeof vi.fn>;
    const started = ok(await startCheckout(user, { kind: "course", slug: COURSE }, deps));
    await vi.waitFor(() => expect(track).toHaveBeenCalled()); // checkout_started
    track.mockClear();

    expect(await cancelCheckout(user, started.orderId, deps)).toEqual({ ok: true, status: "created" });
    expect((await orderRow(started.orderId)).status).toBe("created");
    await vi.waitFor(() =>
      expect(track).toHaveBeenCalledWith(expect.any(String), "payment_failed", {
        productId: `course:${COURSE}`,
        amountPaise: 399900,
        gatewayResult: "dismissed",
      }),
    );

    // UPI approved on the phone after the popup closed: the webhook pays it, and cancel says so.
    await applyPaymentEvent(
      event({ providerRef: started.checkout.providerOrderId, paymentRef: "pay_late01", amountPaise: 399900 }),
      deps,
    );
    await vi.waitFor(() =>
      expect(track).toHaveBeenCalledWith(expect.any(String), "payment_succeeded", expect.anything()),
    );
    track.mockClear();
    expect(await cancelCheckout(user, started.orderId, deps)).toEqual({ ok: true, status: "paid" });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(track).not.toHaveBeenCalled();

    expect(await cancelCheckout(other, started.orderId, deps)).toEqual({ ok: false, code: "not_found" });
  });
});

describe("failures", () => {
  it("marks the order failed and returns gateway_error when the gateway throws", async () => {
    const user = await makeUser();
    const { deps } = makeDeps({
      payments: {
        ...fakePayments,
        createOrder: async () => {
          throw new Error("gateway down");
        },
      },
    });
    expect(await startCheckout(user, { kind: "course", slug: COURSE }, deps)).toEqual({
      ok: false,
      code: "gateway_error",
    });
    const [order] = await db.select().from(orders).where(eq(orders.userId, user));
    expect(order!.status).toBe("failed");
  });
});

describe("coupons", () => {
  it("returns each coupon error code", async () => {
    const user = await makeUser();
    const { deps } = makeDeps();
    const course = { kind: "course" as const, slug: COURSE };
    const preview = (couponCode: string) => previewCheckout(user, { ...course, couponCode }, deps);

    expect(await preview("NOSUCHCODE")).toEqual({ ok: false, code: "coupon_invalid" });
    expect(await preview("!!")).toEqual({ ok: false, code: "coupon_invalid" });
    const expired = await makeCoupon({ endsAt: new Date(NOW.getTime() + 1000) });
    const later = makeDeps({ now: () => new Date(NOW.getTime() + 1000) }).deps;
    expect(await previewCheckout(user, { ...course, couponCode: expired.code }, later)).toEqual({
      ok: false,
      code: "coupon_expired",
    });
    const usedUp = await makeCoupon({ maxUses: 1 });
    await db.update(coupons).set({ usedCount: 1 }).where(eq(coupons.id, usedUp.id));
    expect(await preview(usedUp.code)).toEqual({ ok: false, code: "coupon_used_up" });
    const forBundle = await makeCoupon({ product: { kind: "bundle", slug: BUNDLE.slug } });
    expect(await preview(forBundle.code)).toEqual({ ok: false, code: "coupon_not_for_this" });

    const good = await makeCoupon({ kind: "fixed", value: 50000, product: course });
    expect(ok(await preview(good.code)).price).toEqual({
      pricePaise: 399900,
      discountPaise: 50000,
      amountPaise: 349900,
    });
  });

  it("prices an advertised code only when it works on the product, and never applies it", async () => {
    const user = await makeUser();
    const { deps } = makeDeps();
    const coupon = await makeCoupon({ value: 25, product: { kind: "course", slug: COURSE } });
    expect(await offerFor("course", COURSE, coupon.code.toLowerCase(), deps)).toEqual({
      code: coupon.code,
      amountPaise: 399900 - Math.floor(399900 / 4),
    });
    expect(await offerFor("bundle", BUNDLE.slug, coupon.code, deps)).toBeNull(); // limited to the course
    expect(await offerFor("course", COURSE, "NOSUCHCODE", deps)).toBeNull();
    expect(await offerFor("course", COURSE, null, deps)).toBeNull();

    // The preview charges the plain price and only suggests the code.
    const preview = ok(await previewCheckout(user, { kind: "course", slug: COURSE, offerCode: coupon.code }, deps));
    expect(preview.price).toEqual({ pricePaise: 399900, discountPaise: 0, amountPaise: 399900 });
    expect(preview.offer).toEqual({ code: coupon.code, amountPaise: 299925 });
    // With a code applied, no suggestion; switched off, no suggestion either.
    const applied = ok(
      await previewCheckout(
        user,
        { kind: "course", slug: COURSE, couponCode: coupon.code, offerCode: coupon.code },
        deps,
      ),
    );
    expect(applied.offer).toBeNull();
    ok(await setCouponActive(ADMIN, coupon.id, false));
    expect(await offerFor("course", COURSE, coupon.code, deps)).toBeNull();
  });

  it("refuses a coupon switched off between preview and Pay", async () => {
    const user = await makeUser();
    const { deps } = makeDeps();
    const coupon = await makeCoupon();
    ok(await previewCheckout(user, { kind: "course", slug: COURSE, couponCode: coupon.code }, deps));
    ok(await setCouponActive(ADMIN, coupon.id, false));
    expect(await startCheckout(user, { kind: "course", slug: COURSE, couponCode: coupon.code }, deps)).toEqual({
      ok: false,
      code: "coupon_invalid",
    });
  });

  it("still grants when the coupon was used up between create and paid (counted on paid)", async () => {
    const user = await makeUser();
    const { deps } = makeDeps();
    const coupon = await makeCoupon({ maxUses: 1 });
    const started = ok(await startCheckout(user, { kind: "course", slug: COURSE, couponCode: coupon.code }, deps));
    await db.update(coupons).set({ usedCount: 1 }).where(eq(coupons.id, coupon.id));
    const res = await confirmCheckout(
      user,
      {
        orderId: started.orderId,
        providerRef: started.checkout.providerOrderId,
        paymentRef: "pay_late01",
        signature: FAKE_VALID_SIGNATURE,
      },
      deps,
    );
    expect(ok(res).status).toBe("paid");
    expect(await hasAccess(user, COURSE)).toBe(true);
  });

  it("holds a limited coupon for other learners' unpaid orders, so checkouts at the same time cannot overuse it", async () => {
    const [a, b, c] = [await makeUser(), await makeUser(), await makeUser()];
    const { deps } = makeDeps();
    const coupon = await makeCoupon({ maxUses: 2 });
    const input = { kind: "course" as const, slug: COURSE, couponCode: coupon.code };
    const results = await Promise.all([a, b, c].map((u) => startCheckout(u, input, deps)));
    expect(results.filter((r) => r.ok)).toHaveLength(2);
    expect(results.filter((r) => !r.ok)).toEqual([{ ok: false, code: "coupon_used_up" }]);
  });

  it("does not count a learner's own unpaid order against them, and frees a hold after 30 minutes", async () => {
    const [a, b] = [await makeUser(), await makeUser()];
    const coupon = await makeCoupon({ maxUses: 1 });
    const input = { kind: "course" as const, slug: COURSE, couponCode: coupon.code };
    ok(await startCheckout(a, input, makeDeps().deps));
    ok(await startCheckout(a, input, makeDeps().deps)); // a retry by the same learner
    expect(await startCheckout(b, input, makeDeps().deps)).toEqual({ ok: false, code: "coupon_used_up" });
    const later = makeDeps({ now: () => new Date(NOW.getTime() + 31 * 60 * 1000) }).deps;
    ok(await startCheckout(b, input, later));
  });

  it("admin: refuses non-admins, duplicate codes and bad rules", async () => {
    const learner = { role: "learner" as const, userId: "x" };
    const input = {
      code: "TESTDUP1",
      kind: "percent" as const,
      value: 10,
      product: null,
      endsAt: new Date("2027-01-01T00:00:00Z"),
      maxUses: null,
    };
    expect(await createCoupon(learner, input, NOW)).toEqual({ ok: false, code: "forbidden" });
    ok(await createCoupon(ADMIN, input, NOW));
    expect(await createCoupon(ADMIN, { ...input, code: "testdup1" }, NOW)).toEqual({
      ok: false,
      code: "duplicate_code",
    });
    expect(await createCoupon(ADMIN, { ...input, code: "TESTPCT9", value: 95 }, NOW)).toEqual({
      ok: false,
      code: "invalid_input",
      reason: "bad_percent",
    });
    expect(await setCouponActive(learner, "00000000-0000-0000-0000-000000000000", false)).toEqual({
      ok: false,
      code: "forbidden",
    });
  });
});

describe("admin purchases list (D104)", () => {
  const all = { status: "all" as const, q: "", page: 1 };

  it("refuses non-admins", async () => {
    expect(await listOrdersForAdmin({ role: "learner", userId: "x" }, all)).toEqual({ ok: false, code: "forbidden" });
  });

  it("lists orders with the buyer name, coupon and status; filters by status and exact search; totals net of refunds", async () => {
    const { deps } = makeDeps();
    const before = ok(await listOrdersForAdmin(ADMIN, all, deps)).view.stats;

    const user = await makeUser();
    const coupon = await makeCoupon({ value: 10 });
    const paid = await buy(user, { kind: "course", slug: COURSE, couponCode: coupon.code }, deps);
    const refunded = await buy(user, { kind: "bundle", slug: BUNDLE.slug }, deps);
    const refundedOrder = await orderRow(refunded.started.orderId);
    await applyPaymentEvent(
      event({ type: "refund.processed", paymentRef: refunded.paymentRef, amountPaise: refundedOrder.amountPaise }),
      deps,
    );
    const pending = ok(await startCheckout(await makeUser(), { kind: "course", slug: COURSE }, deps));
    const paidOrder = await orderRow(paid.started.orderId);

    const byPayment = ok(await listOrdersForAdmin(ADMIN, { ...all, q: paid.paymentRef }, deps)).view;
    expect(byPayment.total).toBe(1);
    expect(byPayment.rows[0]).toMatchObject({
      id: paidOrder.id,
      buyerName: "Asha Verma",
      status: "paid",
      couponCode: coupon.code,
      discountPaise: paidOrder.discountPaise,
      amountPaise: paidOrder.amountPaise,
      paymentRef: paid.paymentRef,
      dashboardUrl: null, // the fake gateway has no dashboard
    });
    expect(paidOrder.discountPaise).toBeGreaterThan(0);

    // A coupon code matches whatever the case; our order id matches too.
    const byCoupon = ok(await listOrdersForAdmin(ADMIN, { ...all, q: coupon.code.toLowerCase() }, deps)).view;
    expect(byCoupon.rows.map((r) => r.id)).toEqual([paidOrder.id]);
    expect(byCoupon.rows[0]!.institutionName).toBeNull(); // an ordinary coupon has no institution
    const byId = ok(await listOrdersForAdmin(ADMIN, { ...all, q: refundedOrder.id }, deps)).view;
    expect(byId.rows.map((r) => r.status)).toEqual(["refunded"]);

    const pendingOnly = ok(await listOrdersForAdmin(ADMIN, { ...all, status: "created" }, deps)).view;
    expect(pendingOnly.rows.map((r) => r.id)).toContain(pending.orderId);
    expect(pendingOnly.rows.every((r) => r.status === "created")).toBe(true);

    const after = ok(await listOrdersForAdmin(ADMIN, all, deps)).view.stats;
    expect(after.paidOrders - before.paidOrders).toBe(1);
    expect(after.netRevenuePaise - before.netRevenuePaise).toBe(paidOrder.amountPaise); // the refund nets to zero
    expect(after.refundedPaise - before.refundedPaise).toBe(refundedOrder.amountPaise);
    expect(after.netRevenueLast7DaysPaise - before.netRevenueLast7DaysPaise).toBe(paidOrder.amountPaise);
  });

  it("links each order to the gateway's dashboard only for the gateway that made it", async () => {
    const { deps } = makeDeps();
    const { paymentRef } = await buy(await makeUser(), { kind: "course", slug: COURSE }, deps);
    const linked = { ...deps, payments: { ...fakePayments, dashboardUrl: () => "https://dashboard.example/pay" } };
    const row = ok(await listOrdersForAdmin(ADMIN, { ...all, q: paymentRef }, linked)).view.rows[0]!;
    expect(row.dashboardUrl).toBe("https://dashboard.example/pay");
    const otherGateway = ok(
      await listOrdersForAdmin(ADMIN, { ...all, q: paymentRef }, { ...linked, provider: "razorpay" }),
    );
    expect(otherGateway.view.rows[0]!.dashboardUrl).toBeNull();
  });
});

describe("once-per-person coupons (D106)", () => {
  const OTHER = "sustainability-esg";
  const product = (slug: string, couponCode: string) => ({ kind: "course" as const, slug, couponCode });

  it("anyone may use it, but each learner only once", async () => {
    const coupon = await makeCoupon({ oncePerLearner: true });
    const [asha, ravi] = [await makeUser(), await makeUser()];
    const { deps } = makeDeps();
    expect(ok(await buy(asha, product(COURSE, coupon.code), deps).then((r) => r.confirmed)).status).toBe("paid");

    expect(await previewCheckout(asha, product(OTHER, coupon.code), deps)).toEqual({
      ok: false,
      code: "coupon_already_used",
    });
    expect(await startCheckout(asha, product(OTHER, coupon.code), deps)).toEqual({
      ok: false,
      code: "coupon_already_used",
    });
    // Another learner, and the same learner without the code, are fine.
    expect(ok(await buy(ravi, product(COURSE, coupon.code), deps).then((r) => r.confirmed)).status).toBe("paid");
    expect((await startCheckout(asha, { kind: "course", slug: OTHER }, deps)).ok).toBe(true);
    const listed = ok(await listCoupons(ADMIN)).coupons.find((c) => c.id === coupon.id);
    expect(listed).toMatchObject({ oncePerLearner: true, usedCount: 2 });
  });

  it("an unpaid order ties the coupon to its product (any age); paying again for that product still works", async () => {
    const coupon = await makeCoupon({ oncePerLearner: true });
    const asha = await makeUser();
    const { deps } = makeDeps();
    ok(await startCheckout(asha, product(COURSE, coupon.code), deps)); // popup closed, unpaid
    const nextWeek = makeDeps({ now: () => new Date(NOW.getTime() + 7 * 24 * 60 * 60 * 1000) }).deps;
    expect(await startCheckout(asha, product(OTHER, coupon.code), nextWeek)).toEqual({
      ok: false,
      code: "coupon_already_used",
    });
    expect((await startCheckout(asha, product(COURSE, coupon.code), deps)).ok).toBe(true);
  });

  it("two tabs, two products, one learner, at the same moment: only one order gets the coupon", async () => {
    const coupon = await makeCoupon({ oncePerLearner: true });
    const asha = await makeUser();
    const { deps } = makeDeps();
    const results = await Promise.all([
      startCheckout(asha, product(COURSE, coupon.code), deps),
      startCheckout(asha, product(OTHER, coupon.code), deps),
    ]);
    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.find((r) => !r.ok)).toEqual({ ok: false, code: "coupon_already_used" });
  });

  it("a logged-out preview prices it (nobody known yet); an ordinary coupon still works twice for one learner", async () => {
    const once = await makeCoupon({ oncePerLearner: true });
    const { deps } = makeDeps();
    expect((await previewCheckout(null, product(COURSE, once.code), deps)).ok).toBe(true);

    const plain = await makeCoupon();
    const asha = await makeUser();
    ok(await buy(asha, product(COURSE, plain.code), deps).then((r) => r.confirmed));
    expect((await startCheckout(asha, product(OTHER, plain.code), deps)).ok).toBe(true);
  });
});

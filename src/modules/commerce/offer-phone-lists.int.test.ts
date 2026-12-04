// Integration test for institution codes from a phone list (D107, docs/specs/institution-phone-lists.md): the real
// commerce and auth services + real Postgres (the `self_test` database; PHONE_MATCH_KEY comes from the int-test setup).
// The gateway, queue and analytics are injected fakes. Run with: npm run test:int
import { eq, inArray, like, sql } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { fakePayments } from "@/integrations/payments/fake";
import { FAKE_VALID_SIGNATURE } from "@/integrations/payments/fake-signature";
import { db } from "@/lib/db";
import { formatOfferCode, istDayEnd, istDayStart } from "./offers";
import { coupons, offerBar, offerCodes, offers, orders } from "./schema";
import {
  cancelUnusedInBatch,
  confirmCheckout,
  createCoupon,
  createOffer,
  enrolFree,
  findOfferCodesByPhone,
  getOfferDetails,
  importPhoneList,
  offerCodesCsv,
  offerSlips,
  ownedCourseSlugs,
  previewCheckout,
  saveOfferBar,
  setOfferPaused,
  startCheckout,
  type CommerceDeps,
  type CreateOfferInput,
} from "./service";

const COURSE = "python-for-beginners"; // ₹3,999
const OTHER_COURSE = "sustainability-esg";
const NOW = new Date("2026-12-01T10:00:00Z"); // inside 1–15 Dec (India time)
const ADMIN = { role: "admin" as const, userId: "plist-test-admin" };
const LEARNER_SESSION = { role: "learner" as const, userId: "plist-test-learner" };
const NAME = "Phone List Test Institution";

let counter = 0;
/** A fresh valid mobile per call (+917…), so the unique phone column never clashes between tests. */
const newPhone = () => `+917${String(Date.now()).slice(-6)}${String(counter++ % 1000).padStart(3, "0")}`;
/** The same number as an admin's sheet might hold it. */
const spaced = (e164: string) => `+91 ${e164.slice(3, 8)} ${e164.slice(8)}`;

async function makeUser(phone: string | null): Promise<string> {
  const id = `plist-test-${Date.now()}-${counter++}`;
  await db.execute(
    sql`insert into auth_user (id, name, email, "contactEmail", "phoneNumber") values (${id}, ${"Asha Verma"}, ${id + "@phone.invalid"}, ${"asha@example.com"}, ${phone})`,
  );
  return id;
}

function makeDeps(over: Partial<CommerceDeps> = {}): Partial<CommerceDeps> {
  return {
    payments: fakePayments,
    provider: "fake",
    enqueue: async () => {},
    track: vi.fn(),
    now: () => NOW,
    ...over,
  };
}

const ok = <T extends { ok: boolean }>(res: T) => {
  if (!res.ok) throw new Error(`expected ok, got ${JSON.stringify(res)}`);
  return res as Extract<T, { ok: true }>;
};

let prefixCounter = 0;
const nextPrefix = () => `P${String.fromCharCode(65 + (prefixCounter++ % 26))}${Date.now() % 1000}`.slice(0, 6);

async function makeOffer(over: Partial<CreateOfferInput> = {}) {
  const res = await createOffer(
    ADMIN,
    {
      institutionName: NAME,
      discount: { kind: "percent", value: 40 },
      products: null,
      startsAt: istDayStart("2026-12-01"),
      endsAt: istDayEnd("2026-12-15"),
      count: 0,
      codePrefix: nextPrefix(),
      ...over,
    },
    NOW,
  );
  const offerId = ok(res).offerId;
  const [offer] = await db.select().from(offers).where(eq(offers.id, offerId));
  return { offerId, offer: offer! };
}

const codesOf = (offerId: string) =>
  db.select().from(offerCodes).where(eq(offerCodes.offerId, offerId)).orderBy(offerCodes.batch, offerCodes.code);

const course = (couponCode: string | null, slug = COURSE) => ({ kind: "course" as const, slug, couponCode });

/** The printed code each number got, by position. */
function createdCodes(rows: { index: number; status: string; code?: string }[]): Map<number, string> {
  return new Map(rows.flatMap((r) => (r.status === "created" && r.code ? [[r.index, r.code] as const] : [])));
}

async function pay(userId: string, couponCode: string, deps: Partial<CommerceDeps>, slug = COURSE) {
  const started = ok(await startCheckout(userId, course(couponCode, slug), deps));
  ok(
    await confirmCheckout(
      userId,
      {
        orderId: started.orderId,
        providerRef: started.checkout.providerOrderId,
        paymentRef: `pay_plist${counter++}`,
        signature: FAKE_VALID_SIGNATURE,
      },
      deps,
    ),
  );
  return started.orderId;
}

async function makeCoupon(percent: number) {
  const res = await createCoupon(
    ADMIN,
    {
      code: `TPL${counter++}${Date.now() % 10000}`,
      kind: "percent",
      value: percent,
      product: null,
      endsAt: istDayEnd("2026-12-31"),
      maxUses: null,
    },
    NOW,
  );
  return ok(res).coupon;
}

async function setBar(couponId: string) {
  ok(
    await saveOfferBar(
      ADMIN,
      { enabled: true, couponId, leadText: "Test offer:", highlight: "Off every course" },
      makeDeps(),
    ),
  );
}

async function cleanup() {
  // The bar is global: never leave one behind for another test file.
  await db.delete(offerBar);
  const testOffers = db.select({ id: offers.id }).from(offers).where(eq(offers.institutionName, NAME));
  const testCodes = db.select({ id: offerCodes.id }).from(offerCodes).where(inArray(offerCodes.offerId, testOffers));
  await db.execute(sql`delete from entitlements where user_id like 'plist-test-%'`);
  await db.delete(orders).where(like(orders.userId, "plist-test-%"));
  await db.delete(orders).where(inArray(orders.offerCodeId, testCodes));
  await db.delete(offerCodes).where(inArray(offerCodes.offerId, testOffers));
  await db.delete(offers).where(eq(offers.institutionName, NAME));
  await db.delete(coupons).where(like(coupons.code, "TPL%"));
  await db.execute(sql`delete from auth_user where id like 'plist-test-%'`);
}
beforeEach(async () => {
  await cleanup();
  await db.execute(
    sql`insert into auth_user (id, name, email, role) values (${ADMIN.userId}, '', 'plist-test-admin@phone.invalid', 'admin')`,
  );
});
afterAll(cleanup);

describe("importing a phone list", () => {
  it("creates an empty offer, previews without writing, then makes one batch of locked codes (no number stored)", async () => {
    const { offerId } = await makeOffer({ count: 0 });
    expect(await codesOf(offerId)).toHaveLength(0);
    const [a, b] = [newPhone(), newPhone()];
    const numbers = [a, spaced(b), spaced(a), "12345"];

    const dry = ok(await importPhoneList(ADMIN, offerId, { numbers, dryRun: true }, NOW));
    expect(dry).toEqual({
      ok: true,
      batch: null,
      rows: [
        { index: 0, status: "new" },
        { index: 1, status: "new" },
        { index: 2, status: "duplicate" },
        { index: 3, status: "invalid", reason: "not_mobile" },
      ],
    });
    expect(await codesOf(offerId)).toHaveLength(0);

    const done = ok(await importPhoneList(ADMIN, offerId, { numbers, dryRun: false }, NOW));
    expect(done.batch).toBe(1);
    const made = createdCodes(done.rows);
    expect([...made.keys()]).toEqual([0, 1]);
    expect(done.rows.slice(2)).toEqual([
      { index: 2, status: "duplicate" },
      { index: 3, status: "invalid", reason: "not_mobile" },
    ]);

    const rows = await codesOf(offerId);
    expect(rows).toHaveLength(2);
    for (const r of rows) {
      expect(r.batch).toBe(1);
      expect(r.phoneKey).toMatch(/^[0-9a-f]{64}$/);
    }
    expect(rows.map((r) => r.phoneLast4).sort()).toEqual([a.slice(-4), b.slice(-4)].sort());
    // No column holds the number (or its 10 national digits), and the result never echoes one.
    const stored = JSON.stringify(rows);
    for (const n of [a, b]) {
      expect(stored).not.toContain(n.slice(3));
      expect(JSON.stringify(done)).not.toContain(n.slice(3));
    }

    const view = ok(await getOfferDetails(ADMIN, offerId, { state: "all", page: 1 }, NOW)).view;
    expect(view.batchList).toEqual([{ batch: 1, kind: "list", total: 2, used: 0, open: 2 }]);
    expect(view.codes.map((c) => c.phoneLast4).sort()).toEqual([a.slice(-4), b.slice(-4)].sort());
  });

  it("skips numbers that already have a live code; a cancelled code lets the number get a new one", async () => {
    const { offerId } = await makeOffer();
    const [a, b] = [newPhone(), newPhone()];
    ok(await importPhoneList(ADMIN, offerId, { numbers: [a, b], dryRun: false }, NOW));

    const again = ok(await importPhoneList(ADMIN, offerId, { numbers: [a, b], dryRun: false }, NOW));
    expect(again).toEqual({
      ok: true,
      batch: null,
      rows: [
        { index: 0, status: "already_in_offer" },
        { index: 1, status: "already_in_offer" },
      ],
    });
    expect(await codesOf(offerId)).toHaveLength(2);

    const aCode = (await codesOf(offerId)).find((c) => c.phoneLast4 === a.slice(-4))!;
    await db.update(offerCodes).set({ cancelledAt: NOW }).where(eq(offerCodes.id, aCode.id));
    const reissue = ok(await importPhoneList(ADMIN, offerId, { numbers: [a, b], dryRun: false }, NOW));
    expect(reissue.batch).toBe(2);
    expect(reissue.rows.map((r) => r.status)).toEqual(["created", "already_in_offer"]);
  });

  it("runs two uploads of one list one after the other: one set of codes", async () => {
    const { offerId } = await makeOffer();
    const numbers = [newPhone(), newPhone(), newPhone()];
    const [x, y] = await Promise.all([
      importPhoneList(ADMIN, offerId, { numbers, dryRun: false }, NOW),
      importPhoneList(ADMIN, offerId, { numbers, dryRun: false }, NOW),
    ]);
    const batches = [ok(x).batch, ok(y).batch].sort();
    expect(batches).toEqual([1, null].sort());
    expect(await codesOf(offerId)).toHaveLength(3);
  });

  it("refuses an ended offer, allows a paused one, refuses more than 2,000 numbers, and refuses non-admins", async () => {
    const { offerId, offer } = await makeOffer();
    const later = new Date(offer.endsAt.getTime());
    expect(await importPhoneList(ADMIN, offerId, { numbers: [newPhone()], dryRun: true }, later)).toEqual({
      ok: false,
      code: "invalid_input",
      reason: "offer_ended",
    });
    ok(await setOfferPaused(ADMIN, offerId, true, NOW));
    expect(ok(await importPhoneList(ADMIN, offerId, { numbers: [newPhone()], dryRun: false }, NOW)).batch).toBe(1);

    const many = Array.from({ length: 2001 }, (_, i) => `+9198${String(i).padStart(8, "0")}`);
    expect(await importPhoneList(ADMIN, offerId, { numbers: many, dryRun: true }, NOW)).toEqual({
      ok: false,
      code: "invalid_input",
      reason: "bad_count",
    });

    const numbers = [newPhone()];
    expect(await importPhoneList(LEARNER_SESSION, offerId, { numbers, dryRun: true }, NOW)).toEqual({
      ok: false,
      code: "forbidden",
    });
    expect(await cancelUnusedInBatch(LEARNER_SESSION, offerId, 1, NOW)).toEqual({ ok: false, code: "forbidden" });
    expect(await findOfferCodesByPhone(LEARNER_SESSION, numbers[0]!, NOW)).toEqual({ ok: false, code: "forbidden" });
    expect(await importPhoneList(ADMIN, "00000000-0000-4000-8000-000000000000", { numbers, dryRun: true }, NOW)).toEqual(
      { ok: false, code: "not_found" },
    );
  });
});

describe("checkout with a locked code", () => {
  it("works for the owner only: anyone else gets code_not_yours at preview, start and free enrolment", async () => {
    const ownerPhone = newPhone();
    const [owner, other, noPhone] = [await makeUser(ownerPhone), await makeUser(newPhone()), await makeUser(null)];
    const deps = makeDeps();

    const paid = await makeOffer();
    const code = createdCodes(
      ok(await importPhoneList(ADMIN, paid.offerId, { numbers: [ownerPhone], dryRun: false }, NOW)).rows,
    ).get(0)!;
    const notYours = { ok: false, code: "code_not_yours" };
    expect(ok(await previewCheckout(owner, course(code), deps)).price.amountPaise).toBe(239_940);
    expect(await previewCheckout(other, course(code), deps)).toEqual(notYours);
    expect(await previewCheckout(noPhone, course(code), deps)).toEqual(notYours);
    // Logged out, the lock can't be checked: the price shows, and the re-check after the OTP refuses it.
    expect(ok(await previewCheckout(null, course(code), deps)).price.amountPaise).toBe(239_940);
    expect(await startCheckout(other, course(code), deps)).toEqual(notYours);
    await pay(owner, code, deps);
    expect(await ownedCourseSlugs(owner)).toContain(COURSE);

    const free = await makeOffer({ discount: { kind: "free", value: 0 } });
    const freeCode = createdCodes(
      ok(await importPhoneList(ADMIN, free.offerId, { numbers: [ownerPhone], dryRun: false }, NOW)).rows,
    ).get(0)!;
    expect(await enrolFree(other, course(freeCode, OTHER_COURSE), deps)).toEqual(notYours);
    // Someone else's refusal uses nothing up.
    expect((await codesOf(free.offerId))[0]!.usedAt).toBeNull();
    ok(await enrolFree(owner, course(freeCode, OTHER_COURSE), deps));
    expect(await ownedCourseSlugs(owner)).toContain(OTHER_COURSE);
  });
});

describe("the checkout's suggestion", () => {
  it("suggests a listed learner's own institution offer, and never to anyone else", async () => {
    const ownerPhone = newPhone();
    const [owner, other] = [await makeUser(ownerPhone), await makeUser(newPhone())];
    const deps = makeDeps();
    const { offerId } = await makeOffer();
    const code = createdCodes(
      ok(await importPhoneList(ADMIN, offerId, { numbers: [ownerPhone], dryRun: false }, NOW)).rows,
    ).get(0)!;

    expect(ok(await previewCheckout(owner, course(null), deps)).offer).toEqual({
      source: "institution",
      code,
      amountPaise: 239_940,
      institution: NAME,
    });
    expect(ok(await previewCheckout(other, course(null), deps)).offer).toBeNull();
    expect(ok(await previewCheckout(null, course(null), deps)).offer).toBeNull();

    // With the bar's coupon: the other learner gets the coupon; the owner the cheaper of the two.
    const quarter = await makeCoupon(25); // ₹2,999.25 → 299,925 paise
    await setBar(quarter.id);
    expect(ok(await previewCheckout(other, course(null), deps)).offer).toMatchObject({
      source: "coupon",
      code: quarter.code,
    });
    expect(ok(await previewCheckout(owner, course(null), deps)).offer).toMatchObject({ source: "institution", code });

    const half = await makeCoupon(50);
    await setBar(half.id);
    expect(ok(await previewCheckout(owner, course(null), deps)).offer).toMatchObject({
      source: "coupon",
      amountPaise: 199_950,
    });

    // A tie goes to the institution offer.
    const same = await makeCoupon(40);
    await setBar(same.id);
    expect(ok(await previewCheckout(owner, course(null), deps)).offer).toMatchObject({ source: "institution", code });

    // Once the code is used, it is not suggested again.
    await db.delete(offerBar);
    await pay(owner, code, deps);
    expect(ok(await previewCheckout(owner, course(null, OTHER_COURSE), deps)).offer).toBeNull();
  });

  it("does not suggest an offer the learner already used with a plain code (once per student per offer)", async () => {
    const ownerPhone = newPhone();
    const owner = await makeUser(ownerPhone);
    const deps = makeDeps();
    const { offerId, offer } = await makeOffer({ count: 1 });
    const plain = (await codesOf(offerId))[0]!;
    await pay(owner, formatOfferCode(offer.codePrefix, plain.code), deps, OTHER_COURSE);

    // The list import still makes the code; checkout refuses it (and does not suggest it).
    const code = createdCodes(
      ok(await importPhoneList(ADMIN, offerId, { numbers: [ownerPhone], dryRun: false }, NOW)).rows,
    ).get(0)!;
    expect(code).toBeDefined();
    expect(ok(await previewCheckout(owner, course(null), deps)).offer).toBeNull();
    expect(await previewCheckout(owner, course(code), deps)).toEqual({ ok: false, code: "offer_already_used" });
  });
});

describe("admin support tools", () => {
  it("finds a student's codes by mobile number in every offer, never by a bad number", async () => {
    const phone = newPhone();
    const a = await makeOffer();
    const b = await makeOffer({ discount: { kind: "free", value: 0 } });
    ok(await importPhoneList(ADMIN, a.offerId, { numbers: [phone], dryRun: false }, NOW));
    ok(await importPhoneList(ADMIN, b.offerId, { numbers: [phone], dryRun: false }, NOW));

    const found = ok(await findOfferCodesByPhone(ADMIN, spaced(phone).replace("+91 ", "0"), NOW)).matches;
    expect(found.map((m) => m.offer.id).sort()).toEqual([a.offerId, b.offerId].sort());
    for (const m of found) expect(m.code).toMatchObject({ phoneLast4: phone.slice(-4), state: "unused" });
    expect(ok(await findOfferCodesByPhone(ADMIN, newPhone(), NOW)).matches).toEqual([]);
    expect(await findOfferCodesByPhone(ADMIN, "12345", NOW)).toEqual({ ok: false, code: "invalid_input" });
  });

  it("cancels every unused code of a batch and leaves used ones; CSV and slips show the last 4 digits", async () => {
    const ownerPhone = newPhone();
    const owner = await makeUser(ownerPhone);
    const deps = makeDeps();
    const { offerId } = await makeOffer({ count: 1, products: [{ kind: "course", slug: COURSE }] });
    const other = newPhone();
    const made = createdCodes(
      ok(await importPhoneList(ADMIN, offerId, { numbers: [ownerPhone, other], dryRun: false }, NOW)).rows,
    );
    await pay(owner, made.get(0)!, deps);

    const csv = ok(await offerCodesCsv(ADMIN, offerId, NOW)).csv;
    expect(csv.split("\r\n")[0]).toContain("Code,Status,Used on,Batch,Mobile ending");
    expect(csv).toContain(`,${other.slice(-4)}`);
    expect(csv).not.toContain(other.slice(3));
    const slips = ok(await offerSlips(ADMIN, offerId, 2, NOW)).slips;
    expect(slips).toEqual([expect.objectContaining({ code: made.get(1), phoneLast4: other.slice(-4) })]);

    expect(ok(await cancelUnusedInBatch(ADMIN, offerId, 2, NOW))).toEqual({ ok: true, cancelled: 1 });
    expect(ok(await cancelUnusedInBatch(ADMIN, offerId, 2, NOW))).toEqual({ ok: true, cancelled: 0 });
    const view = ok(await getOfferDetails(ADMIN, offerId, { state: "all", page: 1 }, NOW)).view;
    expect(view.batchList).toEqual([
      { batch: 1, kind: "plain", total: 1, used: 0, open: 1 },
      { batch: 2, kind: "list", total: 2, used: 1, open: 0 },
    ]);
  });
});

// PRIVATE to modules/commerce: database access for institution offers (D105, D107). No rules live here (see offers.ts and
// service.ts). All queries go through Drizzle; the few raw fragments are `sql` templates with bound parameters.
import { and, asc, count, desc, eq, ilike, inArray, isNotNull, isNull, ne, sql, type SQL } from "drizzle-orm";
import { db } from "@/lib/db";
import { coupons, offerCodes, offers, orders } from "./schema";
import type { Tx } from "./repo";
import type { ProductKind } from "./types";

export type OfferRow = typeof offers.$inferSelect;
export type NewOfferRow = typeof offers.$inferInsert;
export type OfferCodeRow = typeof offerCodes.$inferSelect;
type Executor = typeof db | Tx;

const OPEN = ["created", "failed"] as const;
const at = (date: Date) => sql`${date.toISOString()}::timestamptz`;

// ---- Checkout ------------------------------------------------------------------------------------------------------

/** A code and its offer, by the canonical code. */
export async function findOfferCode(
  code: string,
  tx: Executor = db,
): Promise<{ code: OfferCodeRow; offer: OfferRow } | undefined> {
  const [row] = await tx
    .select({ code: offerCodes, offer: offers })
    .from(offerCodes)
    .innerJoin(offers, eq(offers.id, offerCodes.offerId))
    .where(eq(offerCodes.code, code));
  return row;
}

/**
 * Serialises one student's checkouts on one offer until the transaction ends, so two codes of the same offer cannot both
 * get through at once. Always taken before the code row lock (same order everywhere: no deadlock).
 */
export async function lockOfferForStudent(tx: Tx, offerId: string, userId: string): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`offer:${offerId}:${userId}`}, 0))`);
}

/** The code row with a row lock, plus its offer (read in the same transaction). */
export async function lockOfferCode(
  tx: Tx,
  codeId: string,
): Promise<{ code: OfferCodeRow; offer: OfferRow } | undefined> {
  const [code] = await tx.select().from(offerCodes).where(eq(offerCodes.id, codeId)).for("update");
  if (!code) return undefined;
  const [offer] = await tx.select().from(offers).where(eq(offers.id, code.offerId));
  return offer ? { code, offer } : undefined;
}

/** Another student's unpaid order with this code since `since`. With no user, any unpaid order counts. */
export async function isHeldByOther(
  codeId: string,
  userId: string | null,
  since: Date,
  tx: Executor = db,
): Promise<boolean> {
  const conditions: SQL[] = [
    eq(orders.offerCodeId, codeId),
    inArray(orders.status, OPEN),
    sql`${orders.createdAt} >= ${at(since)}`,
  ];
  if (userId) conditions.push(ne(orders.userId, userId));
  const [row] = await tx
    .select({ id: orders.id })
    .from(orders)
    .where(and(...conditions))
    .limit(1);
  return row != null;
}

/**
 * Has this student used a code of this offer, or do they have an unpaid order with one of its codes for anything other
 * than this very code on this very product? Only their own unpaid order with `codeId` on `product` is allowed (they may
 * try paying again). Unpaid orders count at any age: a gateway order can still be paid later, and each paid order is
 * granted, so one code must never sit on two products (or two codes of one offer on one student) at once.
 */
export async function studentUsedOffer(
  offerId: string,
  codeId: string,
  userId: string,
  product: { kind: ProductKind; slug: string },
  tx: Executor = db,
): Promise<boolean> {
  const [used] = await tx
    .select({ id: offerCodes.id })
    .from(offerCodes)
    .where(and(eq(offerCodes.offerId, offerId), eq(offerCodes.usedBy, userId)))
    .limit(1);
  if (used) return true;
  const sameCodeSameProduct = and(
    eq(orders.offerCodeId, codeId),
    eq(orders.productKind, product.kind),
    eq(orders.productSlug, product.slug),
  );
  const [open] = await tx
    .select({ id: orders.id })
    .from(orders)
    .innerJoin(offerCodes, eq(offerCodes.id, orders.offerCodeId))
    .where(
      and(
        eq(offerCodes.offerId, offerId),
        eq(orders.userId, userId),
        inArray(orders.status, OPEN),
        sql`not (${sameCodeSameProduct})`,
      ),
    )
    .limit(1);
  return open != null;
}

/** The student's paid order made with this code, if any (a repeated free enrolment returns it). */
export async function findPaidOrderForCode(tx: Tx, codeId: string, userId: string) {
  const [row] = await tx
    .select()
    .from(orders)
    .where(and(eq(orders.offerCodeId, codeId), eq(orders.userId, userId), eq(orders.status, "paid")))
    .limit(1);
  return row;
}

// ---- Admin: create and generate ------------------------------------------------------------------------------------

export async function insertOffer(tx: Tx, row: NewOfferRow): Promise<OfferRow> {
  const [created] = await tx.insert(offers).values(row).returning();
  return created!;
}

/** Which of these canonical codes are taken, as an offer code or as a coupon code (one namespace at checkout). */
export async function takenCodes(codes: string[], tx: Executor = db): Promise<Set<string>> {
  if (codes.length === 0) return new Set();
  const [asOfferCodes, asCoupons] = await Promise.all([
    tx.select({ code: offerCodes.code }).from(offerCodes).where(inArray(offerCodes.code, codes)),
    tx.select({ code: coupons.code }).from(coupons).where(inArray(coupons.code, codes)),
  ]);
  return new Set([...asOfferCodes, ...asCoupons].map((r) => r.code));
}

export async function isOfferCode(code: string): Promise<boolean> {
  const [row] = await db.select({ id: offerCodes.id }).from(offerCodes).where(eq(offerCodes.code, code)).limit(1);
  return row != null;
}

/** Inserts the codes; a code taken meanwhile is skipped. Returns the codes actually inserted. */
export async function insertCodes(tx: Tx, offerId: string, batch: number, codes: string[], now: Date) {
  if (codes.length === 0) return [];
  const rows = await tx
    .insert(offerCodes)
    .values(codes.map((code) => ({ offerId, code, batch, createdAt: now })))
    .onConflictDoNothing()
    .returning({ code: offerCodes.code });
  return rows.map((r) => r.code);
}

/** The offer row locked for an update (generate more, so two batches never get the same number). */
export async function lockOffer(tx: Tx, offerId: string): Promise<OfferRow | undefined> {
  const [row] = await tx.select().from(offers).where(eq(offers.id, offerId)).for("update");
  return row;
}

export async function codeTotals(offerId: string, tx: Executor = db) {
  const [row] = await tx
    .select({ total: count(), batches: sql<number>`coalesce(max(${offerCodes.batch}), 0)::int` })
    .from(offerCodes)
    .where(eq(offerCodes.offerId, offerId));
  return { total: row?.total ?? 0, batches: row?.batches ?? 0 };
}

// ---- Admin: read ---------------------------------------------------------------------------------------------------

export async function getOffer(id: string): Promise<OfferRow | undefined> {
  const [row] = await db.select().from(offers).where(eq(offers.id, id));
  return row;
}

/** `%` and `_` typed by the admin are matched literally. */
const likeTerm = (q: string) => `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export async function listOffers(q: string, limit: number, offset: number) {
  const where = q ? ilike(offers.institutionName, likeTerm(q)) : undefined;
  const [rows, [counted]] = await Promise.all([
    db.select().from(offers).where(where).orderBy(desc(offers.createdAt), desc(offers.id)).limit(limit).offset(offset),
    db.select({ n: count() }).from(offers).where(where),
  ]);
  return { rows, total: counted?.n ?? 0 };
}

export type CodeCounts = { total: number; used: number; cancelled: number; batches: number };

/** Code counts for each of these offers. */
export async function codeCountsFor(offerIds: string[]): Promise<Map<string, CodeCounts>> {
  if (offerIds.length === 0) return new Map();
  const rows = await db
    .select({
      offerId: offerCodes.offerId,
      total: sql<number>`count(*)::int`,
      used: sql<number>`count(*) filter (where ${offerCodes.usedAt} is not null)::int`,
      cancelled: sql<number>`count(*) filter (where ${offerCodes.cancelledAt} is not null and ${offerCodes.usedAt} is null)::int`,
      batches: sql<number>`max(${offerCodes.batch})::int`,
    })
    .from(offerCodes)
    .where(inArray(offerCodes.offerId, offerIds))
    .groupBy(offerCodes.offerId);
  return new Map(rows.map(({ offerId, ...counts }) => [offerId, counts]));
}

/** The institution name behind each of these offer codes (for the admin purchases list). */
export async function institutionNamesForCodes(codeIds: string[]): Promise<Map<string, string>> {
  if (codeIds.length === 0) return new Map();
  const rows = await db
    .select({ codeId: offerCodes.id, name: offers.institutionName })
    .from(offerCodes)
    .innerJoin(offers, eq(offers.id, offerCodes.offerId))
    .where(inArray(offerCodes.id, codeIds));
  return new Map(rows.map((r) => [r.codeId, r.name]));
}

/** True when an unpaid order (anyone's) since `since` holds the code: the outer query's `offer_codes` row. */
const heldSql = (since: Date) =>
  sql<boolean>`exists (select 1 from ${orders} where ${orders.offerCodeId} = ${offerCodes.id} and ${orders.status} in ('created', 'failed') and ${orders.createdAt} >= ${at(since)})`;

export type CodeFilter = "all" | "unused" | "reserved" | "used" | "cancelled";

function codeFilterWhere(filter: CodeFilter, since: Date): SQL | undefined {
  const open = and(isNull(offerCodes.usedAt), isNull(offerCodes.cancelledAt));
  switch (filter) {
    case "unused":
      return and(open, sql`not ${heldSql(since)}`);
    case "reserved":
      return and(open, heldSql(since));
    case "used":
      return isNotNull(offerCodes.usedAt);
    case "cancelled":
      return and(isNotNull(offerCodes.cancelledAt), isNull(offerCodes.usedAt));
    default:
      return undefined;
  }
}

export type CodeWithHeld = OfferCodeRow & { held: boolean };

/** One page of an offer's codes, oldest batch first, with whether each is held right now. */
export async function listCodes(offerId: string, filter: CodeFilter, since: Date, limit: number, offset: number) {
  const where = and(eq(offerCodes.offerId, offerId), codeFilterWhere(filter, since));
  const [rows, [counted]] = await Promise.all([
    db
      .select({ code: offerCodes, held: heldSql(since) })
      .from(offerCodes)
      .where(where)
      .orderBy(asc(offerCodes.batch), asc(offerCodes.code))
      .limit(limit)
      .offset(offset),
    db.select({ n: count() }).from(offerCodes).where(where),
  ]);
  return { rows: rows.map((r) => ({ ...r.code, held: Boolean(r.held) })), total: counted?.n ?? 0 };
}

/** Every code of an offer (or of one batch), for the slips and the CSV. */
export async function allCodes(offerId: string, batch: number | null, since: Date): Promise<CodeWithHeld[]> {
  const rows = await db
    .select({ code: offerCodes, held: heldSql(since) })
    .from(offerCodes)
    .where(and(eq(offerCodes.offerId, offerId), batch == null ? undefined : eq(offerCodes.batch, batch)))
    .orderBy(asc(offerCodes.batch), asc(offerCodes.code));
  return rows.map((r) => ({ ...r.code, held: Boolean(r.held) }));
}

export async function codeStateCounts(offerId: string, since: Date) {
  const held = heldSql(since);
  const [row] = await db
    .select({
      used: sql<number>`count(*) filter (where ${offerCodes.usedAt} is not null)::int`,
      cancelled: sql<number>`count(*) filter (where ${offerCodes.cancelledAt} is not null and ${offerCodes.usedAt} is null)::int`,
      reserved: sql<number>`count(*) filter (where ${offerCodes.usedAt} is null and ${offerCodes.cancelledAt} is null and ${held})::int`,
      unused: sql<number>`count(*) filter (where ${offerCodes.usedAt} is null and ${offerCodes.cancelledAt} is null and not ${held})::int`,
    })
    .from(offerCodes)
    .where(eq(offerCodes.offerId, offerId));
  return row ?? { used: 0, cancelled: 0, reserved: 0, unused: 0 };
}

/** Paid orders made with this offer's codes: enrolments per course (a bundle counts for each course) and discount. */
export async function offerUsage(offerId: string) {
  const paidWithOffer = and(eq(offerCodes.offerId, offerId), eq(orders.status, "paid"));
  const [byCourse, [totals]] = await Promise.all([
    db
      .select({ slug: sql<string>`unnest(${orders.courseSlugs})`, n: sql<number>`count(*)::int` })
      .from(orders)
      .innerJoin(offerCodes, eq(offerCodes.id, orders.offerCodeId))
      .where(paidWithOffer)
      .groupBy(sql`1`),
    db
      .select({ discount: sql<number>`coalesce(sum(${orders.discountPaise}), 0)::int` })
      .from(orders)
      .innerJoin(offerCodes, eq(offerCodes.id, orders.offerCodeId))
      .where(paidWithOffer),
  ]);
  return { byCourse, totalDiscountPaise: totals?.discount ?? 0 };
}

// ---- Admin: change -------------------------------------------------------------------------------------------------

export async function setOfferStatus(id: string, status: OfferRow["status"], now: Date) {
  const [row] = await db.update(offers).set({ status, updatedAt: now }).where(eq(offers.id, id)).returning();
  return row;
}

export async function setOfferEndsAt(id: string, endsAt: Date, now: Date) {
  const [row] = await db.update(offers).set({ endsAt, updatedAt: now }).where(eq(offers.id, id)).returning();
  return row;
}

/** Cancels an unused code of this offer. Undefined when there is no such code or it is used or cancelled already. */
export async function cancelCode(offerId: string, codeId: string, now: Date) {
  const [row] = await db
    .update(offerCodes)
    .set({ cancelledAt: now })
    .where(
      and(
        eq(offerCodes.id, codeId),
        eq(offerCodes.offerId, offerId),
        isNull(offerCodes.usedAt),
        isNull(offerCodes.cancelledAt),
      ),
    )
    .returning();
  return row;
}

/** A code typed in the admin search (canonical), with its offer. */
export async function findCodeForAdmin(code: string, since: Date) {
  const [row] = await db
    .select({ code: offerCodes, offer: offers, held: heldSql(since) })
    .from(offerCodes)
    .innerJoin(offers, eq(offers.id, offerCodes.offerId))
    .where(eq(offerCodes.code, code));
  return row ? { code: { ...row.code, held: Boolean(row.held) }, offer: row.offer } : undefined;
}

// ---- Phone lists (D107). Keys are HMACs of numbers made by modules/auth; no number ever reaches this file ------------

/** Which of these phone keys already have a live (uncancelled, used or not) code in this offer. */
export async function liveKeysInOffer(offerId: string, keys: string[], tx: Executor = db): Promise<Set<string>> {
  if (keys.length === 0) return new Set();
  const rows = await tx
    .select({ key: offerCodes.phoneKey })
    .from(offerCodes)
    .where(and(eq(offerCodes.offerId, offerId), inArray(offerCodes.phoneKey, keys), isNull(offerCodes.cancelledAt)));
  return new Set(rows.flatMap((r) => (r.key ? [r.key] : [])));
}

export type ListCodeRow = { code: string; phoneKey: string; phoneLast4: string };

/**
 * Inserts codes locked to numbers as one batch. A code taken meanwhile is skipped (the caller makes another for that
 * number). A second live code for one number in one offer throws (the partial unique index), rolling the import back.
 */
export async function insertListBatch(
  tx: Tx,
  offerId: string,
  batch: number,
  rows: ListCodeRow[],
  now: Date,
): Promise<{ code: string; phoneKey: string | null }[]> {
  if (rows.length === 0) return [];
  return tx
    .insert(offerCodes)
    .values(rows.map((r) => ({ offerId, batch, createdAt: now, ...r })))
    .onConflictDoNothing({ target: offerCodes.code })
    .returning({ code: offerCodes.code, phoneKey: offerCodes.phoneKey });
}

/** A learner's open locked codes whose offers are switched on and running now, soonest end first (checkout suggestion). */
export async function lockedCodesForKey(
  phoneKey: string,
  now: Date,
): Promise<{ code: OfferCodeRow; offer: OfferRow }[]> {
  return db
    .select({ code: offerCodes, offer: offers })
    .from(offerCodes)
    .innerJoin(offers, eq(offers.id, offerCodes.offerId))
    .where(
      and(
        eq(offerCodes.phoneKey, phoneKey),
        isNull(offerCodes.usedAt),
        isNull(offerCodes.cancelledAt),
        eq(offers.status, "active"),
        sql`${offers.startsAt} <= ${at(now)}`,
        sql`${offers.endsAt} > ${at(now)}`,
      ),
    )
    .orderBy(asc(offers.endsAt), asc(offerCodes.code))
    .limit(20);
}

/** Cancels every code of one batch that is neither used nor cancelled (a wrong list). Returns how many. */
export async function cancelUnusedInBatch(offerId: string, batch: number, now: Date): Promise<number> {
  const rows = await db
    .update(offerCodes)
    .set({ cancelledAt: now })
    .where(
      and(
        eq(offerCodes.offerId, offerId),
        eq(offerCodes.batch, batch),
        isNull(offerCodes.usedAt),
        isNull(offerCodes.cancelledAt),
      ),
    )
    .returning({ id: offerCodes.id });
  return rows.length;
}

/** Every code locked to this phone key, in every offer, newest first (the admin's search by mobile number). */
export async function codesByKey(phoneKey: string, since: Date, limit = 50) {
  const rows = await db
    .select({ code: offerCodes, offer: offers, held: heldSql(since) })
    .from(offerCodes)
    .innerJoin(offers, eq(offers.id, offerCodes.offerId))
    .where(eq(offerCodes.phoneKey, phoneKey))
    .orderBy(desc(offerCodes.createdAt), asc(offerCodes.code))
    .limit(limit);
  return rows.map((r) => ({ code: { ...r.code, held: Boolean(r.held) }, offer: r.offer }));
}

/** Each batch of an offer: codes, used, open (neither used nor cancelled), and whether it came from a phone list. */
export async function batchSummaries(offerId: string) {
  return db
    .select({
      batch: offerCodes.batch,
      total: sql<number>`count(*)::int`,
      used: sql<number>`count(*) filter (where ${offerCodes.usedAt} is not null)::int`,
      open: sql<number>`count(*) filter (where ${offerCodes.usedAt} is null and ${offerCodes.cancelledAt} is null)::int`,
      list: sql<boolean>`bool_or(${offerCodes.phoneKey} is not null)`,
    })
    .from(offerCodes)
    .where(eq(offerCodes.offerId, offerId))
    .groupBy(offerCodes.batch)
    .orderBy(asc(offerCodes.batch));
}

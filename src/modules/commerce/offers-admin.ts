// PRIVATE to modules/commerce: the admin side of institution offers (D105, docs/specs/institution-offers.md). Pages and
// actions reach it only through service.ts, which re-exports these functions. Every function takes the session and
// checks the admin role again (the page or action has already called requireAdmin()).
// Logs carry offer ids and counts only: no institution names, codes or student data.
import { dateTimeIst, toCsv } from "@/lib/csv";
import { logger } from "@/lib/logger";
import type { SessionView } from "@/modules/auth/service";
import { courseTitles, getProductForSale } from "@/modules/catalog/service";
import {
  CODES_PAGE_SIZE,
  OFFERS_PAGE_SIZE,
  pageCount,
  type CodeListFilters,
  type OfferListFilters,
} from "./admin-offers";
import { generateCodes, type RandomInt } from "./offer-codes";
import {
  codeState,
  formatOfferCode,
  normalizeOfferCode,
  offerState,
  validateCount,
  validateNewOffer,
  type NewOfferInput,
  type ProductRef,
} from "./offers";
import * as offersRepo from "./offers-repo";
import { transaction, type Tx } from "./repo";
import {
  MAX_CODES_PER_OFFER,
  PRODUCT_KINDS,
  type CodeState,
  type CommerceResult,
  type OfferCodeView,
  type OfferDetailsView,
  type OfferSlip,
  type OffersListView,
  type OfferView,
  type ProductKind,
} from "./types";

type AdminSession = Pick<SessionView, "role" | "userId">;
const isAdmin = (session: AdminSession) => session.role === "admin";
const forbidden = { ok: false, code: "forbidden" } as const;
const notFound = { ok: false, code: "not_found" } as const;

/** How long an unpaid order holds a code (same as the checkout's hold). */
const HOLD_MS = 30 * 60 * 1000;
const holdSince = (now: Date) => new Date(now.getTime() - HOLD_MS);

export type OfferAdminDeps = { now: () => Date; rand?: RandomInt; appUrl: string };

// ---- Views ---------------------------------------------------------------------------------------------------------

function parseRef(ref: string): ProductRef | null {
  const [kind, slug] = ref.split(":");
  return kind && slug && (PRODUCT_KINDS as readonly string[]).includes(kind)
    ? { kind: kind as ProductKind, slug }
    : null;
}

function productsOf(row: offersRepo.OfferRow): OfferView["products"] {
  if (!row.productRefs) return null;
  return row.productRefs.flatMap((ref) => {
    const p = parseRef(ref);
    if (!p) return [];
    return [{ ...p, title: getProductForSale(p.kind, p.slug)?.title ?? p.slug }];
  });
}

function toOfferView(row: offersRepo.OfferRow, counts: offersRepo.CodeCounts | undefined, now: Date): OfferView {
  const codes = { total: counts?.total ?? 0, used: counts?.used ?? 0, cancelled: counts?.cancelled ?? 0 };
  return {
    id: row.id,
    institutionName: row.institutionName,
    discount: { kind: row.discountKind, value: row.discountValue },
    products: productsOf(row),
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    paused: row.status === "paused",
    codePrefix: row.codePrefix,
    state: offerState({ paused: row.status === "paused", startsAt: row.startsAt, endsAt: row.endsAt }, codes, now),
    codes,
    batches: counts?.batches ?? 0,
    createdAt: row.createdAt.toISOString(),
  };
}

const toCodeView = (prefix: string, row: offersRepo.CodeWithHeld): OfferCodeView => ({
  id: row.id,
  code: formatOfferCode(prefix, row.code),
  batch: row.batch,
  state: codeState(row, row.held),
  usedAt: row.usedAt?.toISOString() ?? null,
});

async function viewOf(row: offersRepo.OfferRow, now: Date): Promise<OfferView> {
  const counts = await offersRepo.codeCountsFor([row.id]);
  return toOfferView(row, counts.get(row.id), now);
}

// ---- Create and generate -------------------------------------------------------------------------------------------

/**
 * Inserts `count` new codes in one batch. Candidates already taken (as an offer code or a coupon) are skipped and made
 * again; the unique index settles a race. Throws (rolling the transaction back) if it cannot finish, which with ~887
 * million codes per prefix does not happen in practice.
 */
async function addCodes(tx: Tx, offer: offersRepo.OfferRow, batch: number, count: number, now: Date, rand?: RandomInt) {
  let inserted = 0;
  for (let round = 0; inserted < count && round < 5; round++) {
    const candidates = generateCodes(offer.codePrefix, count - inserted, new Set(), rand);
    const taken = await offersRepo.takenCodes(candidates, tx);
    const fresh = candidates.filter((c) => !taken.has(c));
    inserted += (await offersRepo.insertCodes(tx, offer.id, batch, fresh, now)).length;
  }
  if (inserted < count) throw new Error("offer codes: could not make enough unique codes");
  return inserted;
}

/** Creates the offer and its first batch of codes in one transaction. */
export async function createOffer(
  session: AdminSession,
  input: NewOfferInput,
  deps: OfferAdminDeps,
): Promise<CommerceResult<{ offerId: string }>> {
  if (!isAdmin(session)) return forbidden;
  const now = deps.now();
  const checked = validateNewOffer(input, now, (p) => getProductForSale(p.kind, p.slug) != null);
  if (!checked.ok) return { ok: false, code: "invalid_input", reason: checked.reason };
  const o = checked.offer;
  const offer = await transaction(async (tx) => {
    const created = await offersRepo.insertOffer(tx, {
      institutionName: o.institutionName,
      discountKind: o.discount.kind,
      discountValue: o.discount.value,
      productRefs: o.products ? o.products.map((p) => `${p.kind}:${p.slug}`) : null,
      startsAt: o.startsAt,
      endsAt: o.endsAt,
      status: "active",
      codePrefix: o.codePrefix,
      createdBy: session.userId,
      createdAt: now,
      updatedAt: now,
    });
    await addCodes(tx, created, 1, o.count, now, deps.rand);
    return created;
  });
  logger.info("offer created", { offerId: offer.id, codes: o.count });
  return { ok: true, offerId: offer.id };
}

/** A new batch of codes for an existing offer (new admissions). The offer row is locked, so batch numbers never clash. */
export async function generateMoreCodes(
  session: AdminSession,
  offerId: string,
  count: number,
  deps: OfferAdminDeps,
): Promise<CommerceResult<{ batch: number; added: number }>> {
  if (!isAdmin(session)) return forbidden;
  if (!validateCount(count)) return { ok: false, code: "invalid_input", reason: "bad_count" };
  const now = deps.now();
  const result = await transaction(async (tx) => {
    const offer = await offersRepo.lockOffer(tx, offerId);
    if (!offer) return null;
    const totals = await offersRepo.codeTotals(offerId, tx);
    if (totals.total + count > MAX_CODES_PER_OFFER) return "too_many" as const;
    const batch = totals.batches + 1;
    return { batch, added: await addCodes(tx, offer, batch, count, now, deps.rand) };
  });
  if (result == null) return notFound;
  if (result === "too_many") return { ok: false, code: "invalid_input", reason: "too_many_codes" };
  logger.info("offer codes added", { offerId, batch: result.batch, codes: result.added });
  return { ok: true, ...result };
}

// ---- Read ----------------------------------------------------------------------------------------------------------

/** The offers list, newest first. A search that is one code also returns that code with its offer and state. */
export async function listOffers(
  session: AdminSession,
  filters: OfferListFilters,
  deps: Pick<OfferAdminDeps, "now">,
): Promise<CommerceResult<{ view: OffersListView }>> {
  if (!isAdmin(session)) return forbidden;
  const now = deps.now();
  const canonical = filters.q ? normalizeOfferCode(filters.q) : null;
  const [match, { rows, total }] = await Promise.all([
    canonical ? offersRepo.findCodeForAdmin(canonical, holdSince(now)) : Promise.resolve(undefined),
    offersRepo.listOffers(filters.q, OFFERS_PAGE_SIZE, (filters.page - 1) * OFFERS_PAGE_SIZE),
  ]);
  const counts = await offersRepo.codeCountsFor([...rows.map((r) => r.id), ...(match ? [match.offer.id] : [])]);
  return {
    ok: true,
    view: {
      offers: rows.map((r) => toOfferView(r, counts.get(r.id), now)),
      total,
      page: filters.page,
      pageCount: pageCount(total, OFFERS_PAGE_SIZE),
      codeMatch: match
        ? {
            offer: toOfferView(match.offer, counts.get(match.offer.id), now),
            code: toCodeView(match.offer.codePrefix, match.code),
          }
        : null,
    },
  };
}

/** One offer: its numbers (codes by state, enrolments per course, discount given) and one page of its codes. */
export async function getOfferDetails(
  session: AdminSession,
  offerId: string,
  filters: CodeListFilters,
  deps: Pick<OfferAdminDeps, "now">,
): Promise<CommerceResult<{ view: OfferDetailsView }>> {
  if (!isAdmin(session)) return forbidden;
  const now = deps.now();
  const row = await offersRepo.getOffer(offerId);
  if (!row) return notFound;
  const since = holdSince(now);
  const [offer, states, usage, codes] = await Promise.all([
    viewOf(row, now),
    offersRepo.codeStateCounts(offerId, since),
    offersRepo.offerUsage(offerId),
    offersRepo.listCodes(offerId, filters.state, since, CODES_PAGE_SIZE, (filters.page - 1) * CODES_PAGE_SIZE),
  ]);
  const titles = courseTitles(usage.byCourse.map((c) => c.slug));
  return {
    ok: true,
    view: {
      offer,
      stats: {
        ...states,
        enrolmentsByCourse: usage.byCourse
          .map((c) => ({ slug: c.slug, title: titles.get(c.slug) ?? c.slug, enrolments: c.n }))
          .sort((a, b) => b.enrolments - a.enrolments || a.title.localeCompare(b.title)),
        totalDiscountPaise: usage.totalDiscountPaise,
      },
      codes: codes.rows.map((c) => toCodeView(row.codePrefix, c)),
      codesTotal: codes.total,
      codesPage: filters.page,
      codesPageCount: pageCount(codes.total, CODES_PAGE_SIZE),
    },
  };
}

// ---- Change --------------------------------------------------------------------------------------------------------

/** Pausing stops every code of the offer at the next Apply or Pay; resuming lets them work again. */
export async function setOfferPaused(
  session: AdminSession,
  offerId: string,
  paused: boolean,
  deps: Pick<OfferAdminDeps, "now">,
): Promise<CommerceResult> {
  if (!isAdmin(session)) return forbidden;
  const row = await offersRepo.setOfferStatus(offerId, paused ? "paused" : "active", deps.now());
  if (!row) return notFound;
  logger.info("offer switched", { offerId, paused });
  return { ok: true };
}

/** A new (exclusive) end: never in the past and never before the start. */
export async function changeOfferEndDate(
  session: AdminSession,
  offerId: string,
  endsAt: Date,
  deps: Pick<OfferAdminDeps, "now">,
): Promise<CommerceResult> {
  if (!isAdmin(session)) return forbidden;
  const now = deps.now();
  const row = await offersRepo.getOffer(offerId);
  if (!row) return notFound;
  if (Number.isNaN(endsAt.getTime()) || endsAt.getTime() <= now.getTime()) {
    return { ok: false, code: "invalid_input", reason: "ends_in_past" };
  }
  if (endsAt.getTime() <= row.startsAt.getTime()) return { ok: false, code: "invalid_input", reason: "bad_dates" };
  await offersRepo.setOfferEndsAt(offerId, endsAt, now);
  logger.info("offer end changed", { offerId });
  return { ok: true };
}

/** Cancels one unused code (a lost slip). A cancelled code is refused like a used one. */
export async function cancelOfferCode(
  session: AdminSession,
  offerId: string,
  codeId: string,
  deps: Pick<OfferAdminDeps, "now">,
): Promise<CommerceResult> {
  if (!isAdmin(session)) return forbidden;
  const row = await offersRepo.cancelCode(offerId, codeId, deps.now());
  if (!row) return notFound;
  logger.info("offer code cancelled", { offerId });
  return { ok: true };
}

// ---- Downloads -----------------------------------------------------------------------------------------------------

const STATE_LABEL: Record<CodeState, string> = {
  unused: "Unused",
  reserved: "Reserved",
  used: "Used",
  cancelled: "Cancelled",
};

/** Every code with its state and used date (India time), for teachers who share codes digitally. No student data. */
export async function offerCodesCsv(
  session: AdminSession,
  offerId: string,
  deps: Pick<OfferAdminDeps, "now">,
): Promise<CommerceResult<{ csv: string; filename: string }>> {
  if (!isAdmin(session)) return forbidden;
  const row = await offersRepo.getOffer(offerId);
  if (!row) return notFound;
  const codes = await offersRepo.allCodes(offerId, null, holdSince(deps.now()));
  const csv = toCsv(
    ["Code", "Status", "Used on", "Batch"],
    codes.map((c) => [
      formatOfferCode(row.codePrefix, c.code),
      STATE_LABEL[codeState(c, c.held)],
      c.usedAt ? dateTimeIst(c.usedAt) : "",
      String(c.batch),
    ]),
  );
  return { ok: true, csv, filename: `${row.codePrefix.toLowerCase()}-codes.csv` };
}

/**
 * The slips to print: codes that can still be used (unused or reserved), of one batch or all. Each QR opens the site
 * with the code, on the course page when the offer is for one course, else on the courses list.
 */
export async function offerSlips(
  session: AdminSession,
  offerId: string,
  batch: number | null,
  deps: Pick<OfferAdminDeps, "now" | "appUrl">,
): Promise<CommerceResult<{ offer: OfferView; slips: OfferSlip[] }>> {
  if (!isAdmin(session)) return forbidden;
  const now = deps.now();
  const row = await offersRepo.getOffer(offerId);
  if (!row) return notFound;
  const [offer, codes] = await Promise.all([viewOf(row, now), offersRepo.allCodes(offerId, batch, holdSince(now))]);
  const only = offer.products?.length === 1 && offer.products[0]!.kind === "course" ? offer.products[0]!.slug : null;
  const base = new URL(only ? `/learn/${only}` : "/learn", deps.appUrl);
  const slips = codes
    .filter((c) => !c.usedAt && !c.cancelledAt)
    .map((c) => {
      const code = formatOfferCode(row.codePrefix, c.code);
      const url = new URL(base);
      url.searchParams.set("code", code);
      return { code, url: url.toString() };
    });
  return { ok: true, offer, slips };
}

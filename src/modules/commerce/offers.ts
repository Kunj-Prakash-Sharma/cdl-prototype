// Institution offer rules (D105, docs/specs/institution-offers.md). Pure functions: no database, no clock (the caller
// passes `now`), no Node APIs, so the admin form can use the same summary and prefix rules in the browser.
// Code generation needs a secure random source and lives in offer-codes.ts (server only).
import { formatPaise } from "@/lib/format";
import {
  MAX_CODES_PER_BATCH,
  MAX_OFFER_PERCENT,
  MIN_AMOUNT_PAISE,
  type CodeState,
  type OfferDiscount,
  type OfferRuleError,
  type OfferState,
  type PriceBreakdown,
  type ProductKind,
} from "./types";

export type ProductRef = { kind: ProductKind; slug: string };

// ---- Codes ---------------------------------------------------------------------------------------------------------

/** 31 characters with no look-alikes: no 0/O, 1/I/L. */
export const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
/** Random characters after the prefix: 31^6 ≈ 887 million per prefix. */
export const CODE_RANDOM_LENGTH = 6;
const PREFIX = /^[A-Z0-9]{2,6}$/;
const CANONICAL = /^[A-Z0-9]{4,20}$/;

/** A typed code in any case, with or without the dash or spaces, as stored. Null when it cannot be a code. */
export function normalizeOfferCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[\s-]/g, "");
  return CANONICAL.test(code) ? code : null;
}

/** The code as printed: PREFIX-XXXXXX. */
export function formatOfferCode(prefix: string, code: string): string {
  return code.startsWith(prefix) && code.length > prefix.length ? `${prefix}-${code.slice(prefix.length)}` : code;
}

/** "DPS Indore" → "DPSIND": the first 3 letters or digits of each word, up to 6. "OFFER" when nothing is left. */
export function prefixFromName(name: string): string {
  const words = name
    .normalize("NFKD")
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, "")
    .split(/\s+/)
    .filter(Boolean);
  let prefix = "";
  for (const word of words) {
    prefix += word.slice(0, 3);
    if (prefix.length >= 6) break;
  }
  prefix = prefix.slice(0, 6);
  return prefix.length >= 2 ? prefix : "OFFER";
}

export const isValidPrefix = (prefix: string) => PREFIX.test(prefix);

// ---- Dates (India time) --------------------------------------------------------------------------------------------

const IST_OFFSET = "+05:30";
const DAY_MS = 24 * 60 * 60 * 1000;

/** 00:00 India time on the given YYYY-MM-DD: when an offer starts. Invalid Date for a bad string. */
export const istDayStart = (date: string) => new Date(`${date}T00:00:00${IST_OFFSET}`);
/** Midnight after the given day, India time: an offer's (exclusive) end. */
export const istDayEnd = (date: string) => new Date(istDayStart(date).getTime() + DAY_MS);
/** The YYYY-MM-DD (India time) of an instant. */
export const istDate = (at: Date) => new Date(at.getTime() + 5.5 * 60 * 60 * 1000).toISOString().slice(0, 10);
/** The last day an offer works on, as YYYY-MM-DD (its end is the midnight after it). */
export const lastIstDate = (endsAt: Date) => istDate(new Date(endsAt.getTime() - 1));

const dayFormat = (withYear: boolean) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "Asia/Kolkata",
  });

/** "1 Dec 2026". */
export const formatIstDay = (at: Date) => dayFormat(true).format(at);

/** "on 1 Dec 2026", "from 1 Dec to 15 Dec 2026", "from 20 Dec 2026 to 5 Jan 2027". */
export function dateRangeText(startsAt: Date, endsAt: Date): string {
  const last = new Date(endsAt.getTime() - 1);
  if (istDate(startsAt) === istDate(last)) return `on ${formatIstDay(startsAt)}`;
  const sameYear = istDate(startsAt).slice(0, 4) === istDate(last).slice(0, 4);
  return `from ${dayFormat(!sameYear).format(startsAt)} to ${formatIstDay(last)}`;
}

// ---- Price ---------------------------------------------------------------------------------------------------------

/**
 * The price with an offer's discount. A total of ₹0 is a free enrolment (no payment page); any other total is at least
 * ₹1, Razorpay's minimum, as for coupons. All money is integer paise.
 */
export function offerPrice(pricePaise: number, discount: OfferDiscount): PriceBreakdown {
  const raw =
    discount.kind === "free"
      ? pricePaise
      : discount.kind === "percent"
        ? Math.floor((pricePaise * discount.value) / 100)
        : discount.value;
  let discountPaise = Math.min(Math.max(0, raw), pricePaise);
  const left = pricePaise - discountPaise;
  if (left > 0 && left < MIN_AMOUNT_PAISE) discountPaise = Math.max(0, pricePaise - MIN_AMOUNT_PAISE);
  return { pricePaise, discountPaise, amountPaise: pricePaise - discountPaise };
}

/** "40% off", "₹500 off", "Free". */
export function discountLabel(discount: OfferDiscount): string {
  if (discount.kind === "free") return "Free";
  return discount.kind === "percent" ? `${discount.value}% off` : `${formatPaise(discount.value)} off`;
}

// ---- The checks at Apply and at Pay/Enrol --------------------------------------------------------------------------

/** The fields of an offer the checks read. */
export type OfferRule = {
  paused: boolean;
  startsAt: Date;
  endsAt: Date;
  /** "course:<slug>" / "bundle:<slug>"; null = every product. */
  productRefs: string[] | null;
};

/** `phoneKey`: set on a code from a phone list (D107), which works only for the learner logged in with that number. */
export type CodeRule = { usedAt: Date | null; cancelledAt: Date | null; phoneKey: string | null };

export type OfferCheckError =
  | "code_used"
  | "code_not_yours"
  | "offer_paused"
  | "code_not_active_yet"
  | "coupon_expired"
  | "coupon_not_for_this"
  | "offer_already_used"
  | "code_in_use";

export const productRef = (product: ProductRef) => `${product.kind}:${product.slug}`;

/**
 * Can this student use this code on this product now? The start is inclusive and the end exclusive. `heldByOther`: an
 * unpaid order of another student holds the code (30 minutes). `studentUsedOffer`: this student already used a code of
 * the same offer, or is paying with another one of its codes. `lockedToOther` (D107): the code is locked to a mobile
 * number that is not the logged-in learner's; it is checked right after "used", so someone else's code reveals nothing
 * more about its offer. A code with no lock ignores it.
 */
export function checkOfferCode(input: {
  offer: OfferRule;
  code: CodeRule;
  product: ProductRef;
  now: Date;
  heldByOther: boolean;
  studentUsedOffer: boolean;
  lockedToOther: boolean;
}): { ok: true } | { ok: false; code: OfferCheckError } {
  const { offer, code, product, now } = input;
  if (code.cancelledAt || code.usedAt) return { ok: false, code: "code_used" };
  if (code.phoneKey && input.lockedToOther) return { ok: false, code: "code_not_yours" };
  if (offer.paused) return { ok: false, code: "offer_paused" };
  if (now.getTime() < offer.startsAt.getTime()) return { ok: false, code: "code_not_active_yet" };
  if (now.getTime() >= offer.endsAt.getTime()) return { ok: false, code: "coupon_expired" };
  if (offer.productRefs && !offer.productRefs.includes(productRef(product))) {
    return { ok: false, code: "coupon_not_for_this" };
  }
  if (input.studentUsedOffer) return { ok: false, code: "offer_already_used" };
  if (input.heldByOther) return { ok: false, code: "code_in_use" };
  return { ok: true };
}

// ---- States for the admin screens ----------------------------------------------------------------------------------

export function offerState(
  offer: Pick<OfferRule, "paused" | "startsAt" | "endsAt">,
  codes: { total: number; used: number; cancelled: number },
  now: Date,
): OfferState {
  if (offer.paused) return "paused";
  if (now.getTime() < offer.startsAt.getTime()) return "scheduled";
  if (now.getTime() >= offer.endsAt.getTime()) return "expired";
  if (codes.total > 0 && codes.used + codes.cancelled >= codes.total) return "all_used";
  return "active";
}

export function codeState(code: Pick<CodeRule, "usedAt" | "cancelledAt">, held: boolean): CodeState {
  if (code.cancelledAt) return "cancelled";
  if (code.usedAt) return "used";
  return held ? "reserved" : "unused";
}

// ---- The admin's new offer -----------------------------------------------------------------------------------------

export type NewOfferInput = {
  institutionName: string;
  /** A fixed discount is in paise. */
  discount: OfferDiscount;
  /** Null = every course and bundle. */
  products: ProductRef[] | null;
  startsAt: Date;
  endsAt: Date;
  /** Number of students = codes to make now. 0 = none yet: codes come from a phone list later (D107). */
  count: number;
  codePrefix: string;
};

const CONTROL_OR_MARKUP = /[\u0000-\u001f\u007f<>]/;

/** The institution name as saved: trimmed, inner spaces collapsed. Null when it is not 2–80 plain characters. */
export function cleanInstitutionName(name: string): string | null {
  const cleaned = name.trim().replace(/\s+/g, " ");
  if (cleaned.length < 2 || cleaned.length > 80 || CONTROL_OR_MARKUP.test(cleaned)) return null;
  return cleaned;
}

/** A batch of codes from "generate more": 1–2,000. */
export function validateCount(count: number): boolean {
  return Number.isInteger(count) && count >= 1 && count <= MAX_CODES_PER_BATCH;
}

/** The codes made with a new offer: 0–2,000. 0 = an empty offer, ready for a phone list (D107). */
export function validateCreateCount(count: number): boolean {
  return count === 0 || validateCount(count);
}

/**
 * The admin's create rules. `exists` says whether a course or bundle is in the catalog. Returns the cleaned offer, or
 * why it is refused (the form owns the wording).
 */
export function validateNewOffer(
  input: NewOfferInput,
  now: Date,
  exists: (product: ProductRef) => boolean,
): { ok: true; offer: NewOfferInput } | { ok: false; reason: OfferRuleError } {
  const institutionName = cleanInstitutionName(input.institutionName);
  if (!institutionName) return { ok: false, reason: "bad_institution" };
  const { discount } = input;
  if (discount.kind === "percent") {
    if (!Number.isInteger(discount.value) || discount.value < 1 || discount.value > MAX_OFFER_PERCENT) {
      return { ok: false, reason: "bad_percent" };
    }
  } else if (discount.kind === "fixed") {
    if (!Number.isInteger(discount.value) || discount.value < MIN_AMOUNT_PAISE)
      return { ok: false, reason: "bad_fixed" };
  }
  let products: ProductRef[] | null = null;
  if (input.products) {
    const seen = new Map(input.products.map((p) => [productRef(p), p]));
    products = [...seen.values()];
    if (products.length === 0 || !products.every(exists)) return { ok: false, reason: "bad_products" };
  }
  if (Number.isNaN(input.startsAt.getTime()) || Number.isNaN(input.endsAt.getTime())) {
    return { ok: false, reason: "bad_dates" };
  }
  if (input.endsAt.getTime() <= input.startsAt.getTime()) return { ok: false, reason: "bad_dates" };
  if (input.endsAt.getTime() <= now.getTime()) return { ok: false, reason: "ends_in_past" };
  if (!validateCreateCount(input.count)) return { ok: false, reason: "bad_count" };
  const codePrefix = input.codePrefix.trim().toUpperCase();
  if (!isValidPrefix(codePrefix)) return { ok: false, reason: "bad_prefix" };
  return {
    ok: true,
    offer: {
      ...input,
      institutionName,
      discount: discount.kind === "free" ? { kind: "free", value: 0 } : discount,
      products,
      codePrefix,
    },
  };
}

// ---- Words ---------------------------------------------------------------------------------------------------------

/** What the offer works on: "all courses and bundles", one title, "3 courses", "3 courses and bundles". */
export function productsText(products: { kind: ProductKind; title: string }[] | null): string {
  if (!products) return "all courses and bundles";
  if (products.length === 1) return products[0]!.title;
  return products.every((p) => p.kind === "course")
    ? `${products.length} courses`
    : `${products.length} courses and bundles`;
}

/**
 * The plain-English summary the admin reads before saving: "200 students of DPS Indore get 40% off on 3 courses, from
 * 1 Dec to 15 Dec 2026. Each student gets their own code, which works once."
 */
export function offerSummary(input: {
  institutionName: string;
  discount: OfferDiscount;
  products: { kind: ProductKind; title: string }[] | null;
  startsAt: Date;
  endsAt: Date;
  count: number;
}): string {
  const name = input.institutionName.trim();
  const who =
    input.count === 0
      ? `Students of ${name}`
      : `${input.count.toLocaleString("en-IN")} ${input.count === 1 ? "student" : "students"} of ${name}`;
  const get = input.count === 1 ? "gets" : "get";
  const what =
    input.discount.kind === "free"
      ? `${get} ${productsText(input.products)} free`
      : `${get} ${discountLabel(input.discount)} on ${productsText(input.products)}`;
  const when = dateRangeText(input.startsAt, input.endsAt);
  if (input.count === 0) {
    return `${who} ${what}, ${when}. No codes yet: add students from a phone list, or generate codes, on the offer's page.`;
  }
  const each = input.count === 1 ? "The student gets their own code" : "Each student gets their own code";
  return `${who} ${what}, ${when}. ${each}, which works once.`;
}

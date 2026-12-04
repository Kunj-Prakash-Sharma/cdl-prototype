// Offer bar rules (D108, docs/specs/offer-bar.md). Pure functions: no database, no clock (the caller passes `now`).
// Safe to import from client components (the admin form checks the same rules before it saves).
// The bar advertises one public coupon; it is never applied for the learner (D84).
import { istDate, lastIstDate } from "./offers";
import { OFFER_BAR_TEXT_MAX, OFFER_BAR_TEXT_MIN, type OfferBarRuleError } from "./types";

/** The coupon fields the bar reads. */
export type BarCoupon = { active: boolean; endsAt: Date; maxUses: number | null; usedCount: number };

export type OfferBarInput = { enabled: boolean; couponId: string | null; leadText: string; highlight: string };

// Control characters (C0, DEL, C1), the Unicode line and paragraph separators, and markup. Checked on the raw text, so a
// newline or a tab is refused rather than quietly turned into a space.
const CONTROL_OR_MARKUP = /[\u0000-\u001f\u007f-\u009f\u2028\u2029<>]/;

/** Characters as a person counts them (an emoji is one), for the 2–40 rule and the form's counter. */
export const barTextLength = (text: string) => Array.from(text.trim().replace(/\s+/g, " ")).length;

/** The text as saved: trimmed, inner spaces collapsed. Null when it is not 2–40 plain characters on one line. */
export function cleanBarText(raw: string): string | null {
  if (CONTROL_OR_MARKUP.test(raw)) return null;
  const cleaned = raw.trim().replace(/\s+/g, " ");
  const length = Array.from(cleaned).length;
  return length >= OFFER_BAR_TEXT_MIN && length <= OFFER_BAR_TEXT_MAX ? cleaned : null;
}

/** Can the coupon be advertised now? Switched on, before its (exclusive) end, and not used up. */
export function couponLive(coupon: BarCoupon, now: Date): boolean {
  return (
    coupon.active &&
    now.getTime() < coupon.endsAt.getTime() &&
    (coupon.maxUses == null || coupon.usedCount < coupon.maxUses)
  );
}

/**
 * The admin's save rules. `coupon` is the picked coupon as stored (null when none is picked). When the bar is off the
 * coupon may be missing or dead: the settings are kept for later. Returns the cleaned input, or why it is refused.
 */
export function validateOfferBar(
  input: OfferBarInput,
  coupon: BarCoupon | null,
  now: Date,
): { ok: true; bar: OfferBarInput } | { ok: false; reason: OfferBarRuleError } {
  const leadText = cleanBarText(input.leadText);
  if (!leadText) return { ok: false, reason: "bad_lead" };
  const highlight = cleanBarText(input.highlight);
  if (!highlight) return { ok: false, reason: "bad_highlight" };
  if (input.enabled) {
    if (!input.couponId) return { ok: false, reason: "coupon_required" };
    if (!coupon || !couponLive(coupon, now)) return { ok: false, reason: "coupon_unavailable" };
  }
  return { ok: true, bar: { enabled: input.enabled, couponId: input.couponId, leadText, highlight } };
}

/** Does the bar show? On, with a coupon that is live right now. Checked on every request. */
export function offerBarVisible(
  bar: { enabled: boolean } | null | undefined,
  coupon: BarCoupon | null | undefined,
  now: Date,
): boolean {
  return !!bar?.enabled && !!coupon && couponLive(coupon, now);
}

const dayFormat = (withYear: boolean) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "Asia/Kolkata",
  });

/**
 * The last day the coupon works, as the bar says it: the India-time day before `endsAt` (which is exclusive), "15 Jan",
 * with the year only when that day is not in this year (India time).
 */
export function barLastDay(endsAt: Date, now: Date): string {
  const withYear = lastIstDate(endsAt).slice(0, 4) !== istDate(now).slice(0, 4);
  return dayFormat(withYear).format(new Date(endsAt.getTime() - 1));
}

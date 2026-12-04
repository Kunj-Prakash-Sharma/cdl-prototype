# Spec: Institution offers (school, college and university codes)

- **Status:** implemented
- **Owner:** Tanvi
- **Epic:** E15 (Odoo 5405, stories E15-S1 to E15-S7)
- **Related decisions:** D84, D99, D100, D101, D102, **D105** (this spec's choices)

## Goal
When the client visits a school, college or university, an admin creates a discount only for that institution's students in a few clicks. The admin enters how many students the offer is for, the app generates one **single-use code per student**, and the admin prints them as slips (or downloads a CSV). Each code works once, for one student, between a start and an end day, on all products or the selected ones. At 100% off the student enrols free without the payment page.

## Scope
1. **Backend rules (S1):** `offers` and `offer_codes` tables; the code checks at Apply and again at Pay/Enrol; a 30-minute hold while a student pays; once per student per offer; codes marked used in the same transaction that marks the order paid.
2. **Codes and slips (S2):** generate 1–2,000 codes per batch (10,000 per offer; **Dec 3, 2026, D107:** 0–2,000 when the offer is created, so a list-only offer starts empty) with a prefix from the institution name; printable A4 slips with a QR code; a CSV of code, status and used date; generate more; cancel one code.
3. **Free enrolment (S3):** a ₹0 total enrols without Razorpay, in one transaction, idempotently.
4. **Admin form (S4):** "New institution offer" with a plain-English summary before saving.
5. **Manage offers (S5):** list with "Used X of N" and a status, search by institution or code, pause/resume, change the end date, generate more, cancel a code, usage numbers.
6. **Student messages (S6):** a fixed message per refusal; the QR link fills in the checkout's code box.
7. **Docs and security review (S7):** D105, this spec, `/security-review` before merge.

## Out of scope
- Changing coupons: the 90% cap, the one-product limit and max uses stay (D84, D99). Offers are separate.
- Stacking a coupon and an offer code (one code per order, as D84).
- Giving a code back after a refund. A refunded order's code stays used.
- A server-made PDF file: slips are printed or saved as PDF by the browser, like the report (D105).
- Student names or phones on the CSV or slips. **Dec 3, 2026:** codes from a phone list are D107 ([institution-phone-lists.md](institution-phone-lists.md)); their slips and CSV show only the last 4 digits.

## Data model (`src/modules/commerce/schema.ts`, migration 0009)

| Table | Columns | Notes |
|---|---|---|
| `offers` | `id uuid pk`, `institution_name text`, `discount_kind enum(percent, fixed, free)`, `discount_value int` (percent 1–99, fixed paise, 0 for free), `product_refs text[] null` (`"course:<slug>"` / `"bundle:<slug>"`; null = all), `starts_at`, `ends_at` (timestamptz, exclusive), `status enum(active, paused)`, `code_prefix text`, `created_by` (fk auth user, set null), `created_at`, `updated_at` | An institution name is not personal data |
| `offer_codes` | `id uuid pk`, `offer_id uuid fk offers restrict`, `code text` (canonical: uppercase, no dash), `batch int` (1 for the first generation, +1 per "generate more"), `created_at`, `cancelled_at null`, `used_at null`, `used_by text null` (fk auth user, set null) | `unique(code)`, `index(offer_id, batch)`, `index(offer_id, used_by)` |
| `orders` | **new** `offer_code_id uuid null fk offer_codes restrict` | `index(offer_code_id)`. `coupon_code` holds the code as shown (`DPSIND-7K2Q9X`), so the purchases list shows and finds it. A free order has `provider = 'free'`, `amount_paise = 0`, no gateway ids |

## Pure rules (`src/modules/commerce/offers.ts`, client-safe, unit-tested)
- `normalizeOfferCode(input)`: uppercase, drop spaces and dashes, `^[A-Z0-9]{4,20}$` or null.
- `formatOfferCode(prefix, code)`: `PREFIX-REST`.
- `prefixFromName(name)`: the first 3 letters/digits of each word until 6 ("DPS Indore" → `DPSIND`); `OFFER` when nothing is left.
- `CODE_ALPHABET` = `23456789ABCDEFGHJKMNPQRSTUVWXYZ` (31, no 0/O/1/I/L); random part 6 characters.
- `offerPrice(pricePaise, discount)`: percent = `floor(price × pct / 100)`, fixed = value, free = price; capped at the price; **₹0 stays ₹0 (free); 1–99 paise becomes ₹1**.
- `checkOfferCode({ offer, code, product, now, heldByOther, studentUsedOffer })`, in this order:
  1. cancelled or used → `code_used`
  2. paused → `offer_paused`
  3. `now < starts_at` → `code_not_active_yet`
  4. `now >= ends_at` → `coupon_expired`
  5. product not in `product_refs` (when set) → `coupon_not_for_this`
  6. `studentUsedOffer` → `offer_already_used`: a code of this offer used by the student, or an unpaid order of theirs (any age) with another code of the offer or with this code on another product. Only their own unpaid order with this code on this product is allowed (paying again)
  7. `heldByOther` → `code_in_use`
- `validateNewOffer(input, now, priceOf)` → the cleaned offer or a reason: `bad_institution` (2–80 chars), `bad_percent` (1–99), `bad_fixed` (≥ ₹1), `bad_products` (none ticked, or unknown), `bad_dates` (end day before start day), `ends_in_past`, `bad_count` (0–2,000 at creation since D107; "generate more" keeps `validateCount`, 1–2,000), `bad_prefix` (`^[A-Z0-9]{2,6}$`).
- `offerState(offer, counts, now)`: `paused` → `scheduled` → `expired` → `all_used` → `active`. `codeState(code, held)`: `cancelled`, `used`, `reserved`, `unused`.
- `offerSummary(...)`: "200 students of DPS Indore get 40% off on 3 courses, from 1 Dec to 15 Dec 2026. Each student gets their own code, which works once."

Server-only `offer-codes.ts`: `generateCodes(prefix, count, randomInt = crypto.randomInt)` returns unique canonical codes.

## Service (`src/modules/commerce/service.ts`, public)
- `previewCheckout(userId | null, { kind, slug, couponCode })` and `startCheckout`: a typed code is looked up as a **coupon first** (only a dash-free 4–20 code can be one), then as an offer code. Offer codes run `checkOfferCode` with the student's context (null user: nothing of theirs is known, every open order counts as someone else's).
- `startCheckout` for an offer code, inside the order transaction: `pg_advisory_xact_lock(offer, student)`, then the code row `FOR UPDATE`, then the checks again. A ₹0 total returns `free_enrolment` (no order).
- **`enrolFree(userId, { kind, slug, couponCode })`**: the same locks and checks; needs a name and contact email (`details_required`); a total above ₹0 → `payment_required`; a single course already owned → `already_owned`. In one transaction: a `created` order with provider `free` and amount 0, then `markPaid` (entitlements, code used). After commit: the receipt job (₹0) and `payment_succeeded { gatewayResult: "free" }`. If the code is already used **by this student for this product**, it returns that order (idempotent).
- `markPaid` also marks the order's offer code used (`used_at`, `used_by`) when it is not yet.
- Admin (each takes the session and checks the role again): `createOffer`, `listOffers({ q, page })` (with a code search result), `getOfferDetails(id, { codesPage, codeStatus })`, `setOfferPaused`, `changeOfferEndDate`, `generateMoreCodes`, `cancelOfferCode`, `offerCodesCsv`, `offerSlips(id, batch | null)`.
- `createCoupon` refuses a code that is an offer code (`duplicate_code`); code generation skips existing coupon codes.

## Actions (`actions.ts`)
- `enrolFreeAction({ kind, slug, couponCode })`: `getSession()` (else `login_required`), the start limiter (10 / hour), then `enrolFree`.
- Admin: `createOfferAction`, `setOfferPausedAction`, `changeOfferEndDateAction`, `generateMoreCodesAction`, `cancelOfferCodeAction`, `offerCodesCsvAction`. Each zod-validates, then `requireAdmin()`. Dates arrive as `YYYY-MM-DD` (India time).
- The existing coupon limits cover offer codes: a preview with a code is 20 / hour per learner (or IP when logged out).

## Error codes (new, `types.ts`; the UI owns the wording)
| Code | Student message |
|---|---|
| `coupon_invalid` | That code isn't valid. |
| `code_not_active_yet` | This code is not active yet. |
| `coupon_expired` | That code has expired. |
| `code_used` | This code has already been used. |
| `offer_already_used` | You have already used an offer from this institution. |
| `coupon_not_for_this` | That code doesn't work on this course. |
| `offer_paused` | This offer is paused right now. |
| `code_in_use` | Someone is paying with this code right now. If it's yours, try again in 30 minutes. |
| `free_enrolment` / `payment_required` | (not shown: the checkout reloads the total) |

## UI
- **Checkout** (`checkout-modal.tsx`): new messages; the code box starts with the code saved from a QR link (never applied for the student); a ₹0 total shows **"Enrol for free"** (`checkout-enrol-free`), "No payment needed" instead of the payment-partner note, and calls `enrolFreeAction`. Logged out: Continue → OTP → enrol at once, like Pay.
- **QR landing** (`offer-code-catcher.tsx`, public layout): reads `?code=`, keeps it in `sessionStorage` (try/catch), removes it from the URL and shows "Code X saved. Pick a course and tap Apply at checkout."
- **Admin** (all under `/admin/coupons`, tabs "Coupons" / "Institution offers"):
  - `/admin/coupons/offers`: search (institution or one code), offer cards with "Used X of N" and status, "New institution offer".
  - `/admin/coupons/offers/new`: the form and the live summary. Saving goes to the offer page.
  - `/admin/coupons/offers/[id]`: summary, status, Download slips (PDF) per batch, Download CSV, pause/resume, change end date, generate more, usage (codes by state, enrolments per course, total discount), codes list (50 a page, filter by state, cancel).
  - `/admin/coupons/offers/[id]/slips?batch=N`: the print page; the admin shell is hidden in print.

## Invariants
- No institution names, codes, names, phones or emails in logs or analytics (order and offer ids only).
- Card data never touches our servers; a free enrolment never opens the gateway.
- The price is computed only on the server; the browser sends a kind, a slug and a code.
- Every admin page and action calls `requireAdmin()`; the service checks the role again.

## Verification
- Unit: `offers.test.ts` (normalise, prefix, price incl. ₹0 and the ₹1 floor, every check incl. the exact start and end instants, validation, states, summary), `offer-codes.test.ts` (alphabet, length, uniqueness).
- Integration: `offers.int.test.ts` (create + codes, preview/start messages, used, reserved by another student but not by self, two codes of one offer, wrong course, paused, cancelled, free enrolment, the same code by two students at once → one enrolment, a double tap → one order, `startCheckout` refuses ₹0, a paid order marks the code used, coupons unchanged, admin role checks, CSV).
- E2E: `institution-offers.spec.ts` at 375px and desktop: an admin creates a Free offer, opens the slips, a learner follows the QR link, taps Apply and **Enrol for free**, and owns the course; no sideways scroll.
- `/security-review` before merge (payments change).

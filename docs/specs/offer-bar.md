# Spec: Admin-controlled offer bar

- **Status:** implemented (Dec 3, 2026, branch `feat/offer-bar`). One small difference from the text below: the seed adds the bar only when there is none (it never overwrites a bar changed in `/admin`). The "lower total wins" rule against D107's institution suggestion is built with D107 (branch `feat/institution-phone-lists`, in `previewCheckout`)
- **Owner:** Tanvi
- **Related decisions:** **D108** (this spec's choices), D92 and D100 (the bar was sample content until now), D84, D106

## Goal
An admin chooses which coupon the strip above the header advertises and writes its words. Learners see it on every public page and tap the code to copy it, as they do with `NEWYEAR26` today. The bar can't advertise a dead code: it hides itself when the coupon expires, is switched off or is used up.

## Scope
1. **One bar, admin data.** A single settings row: on/off, the coupon, a lead text ("New Year offer:") and a highlight ("25% off every course"). "ends 15 Jan" comes from the coupon's end date, so it can't be wrong.
2. **Admin screen** `/admin/coupons/bar` (a third tab, "Top bar"): the form with a live preview at phone width.
3. **The site follows the bar.** The strip, the "Get it for ₹X with code Y" line on course pages and the checkout's tap-to-apply suggestion all use the bar's coupon. With the bar off, none of them show.
4. **`sampleOffer` is removed** from `src/content/samples.ts` (one E14-S5 item done). `npm run db:seed` makes the same bar locally.

## Out of scope
- Text-only notices with no code, several bars, rotating bars, a schedule ("show from/until"), links in the bar, colours per bar.
- Institution codes in the bar (each is one student's, D105/D107).
- A per-learner bar (D107: a student's institution offer shows in checkout only).
- The home page lines that repeat the code ("… with NEWYEAR26" in the facts list and under the last call to action) are **removed**, not wired: the bar already shows the code on every page, and the home page stays fully static.

## Display rule
The bar shows when **all** of these hold, checked on every request:
- the bar is on and has a coupon,
- the coupon is active (`coupons.active`), `now < ends_at`, and not used up (`max_uses` is null or `used_count < max_uses`).

It shows `{leadText} <b>{highlight}</b> with code [CODE] Tap to copy · ends {last day}`, where the last day is the India-time day before `ends_at` (the coupon list's `lastDay` rule), as "15 Jan" (with the year only when it isn't this year). Hidden in print, as today.

**"Get it for ₹X with code Y"** (`offerFor`) and the **checkout suggestion** use the bar's coupon, under the same rule. For a logged-in learner, the suggestion also runs the D106 check: a once-per-person coupon they have already used is not suggested. When D107's institution suggestion also applies, the lower total wins (a tie goes to the institution offer).

## Files and interfaces
- **Schema** (`src/modules/commerce/schema.ts`, next migration): `offer_bar`, a single row (no PII).

  | Column | Type | Notes |
  |---|---|---|
  | `id` | `smallint pk default 1` | check `id = 1`: there is only ever one row |
  | `enabled` | `boolean not null default false` | |
  | `coupon_id` | `uuid null fk coupons on delete set null` | |
  | `lead_text` | `text not null` | |
  | `highlight` | `text not null` | |
  | `updated_by` | `text null fk auth user on delete set null` | |
  | `updated_at` | `timestamptz not null default now()` | |

  No row (fresh production database) = no bar.
- **`src/modules/commerce/offer-bar.ts`** (new, pure, client-safe):
  - `validateOfferBar(input, coupon | null, now)` returns the cleaned input or `bad_lead`, `bad_highlight`, `coupon_required` (on, with no coupon), or `coupon_unavailable` (on, with a coupon that is off, ended or used up).
  - `offerBarVisible(bar, coupon, now): boolean`.
  - `barLastDay(endsAt, now): string`.
  - Text rule: trimmed, inner spaces collapsed, **2–40 characters**, a single line, no control characters, no `<` or `>`. Rendered as plain text only (never as HTML).
- **`src/modules/commerce/service.ts`:**
  - `getOfferBar(deps?): Promise<OfferBarView | null>` (public, no session): `{ leadText, highlight, code, lastDay }`.
  - `getOfferBarSettings(session): CommerceResult<{ bar: OfferBarSettings | null; coupons: CouponOption[] }>` (admin): the coupons that can be picked are active, unexpired and not used up, each with its scope (all products or one product name) and "once per person".
  - `saveOfferBar(session, input): CommerceResult<{ bar: OfferBarSettings }>` (admin): an upsert of row 1.
  - `offerFor(kind, slug, deps?)` **drops its `code` argument** and reads the bar's coupon itself. `previewCheckout` **drops `offerCode`** the same way and takes `userId` into the suggestion check.
- **`src/modules/commerce/actions.ts`:** `saveOfferBarAction({ enabled: boolean, couponId: uuid | null, leadText: string.max(100), highlight: string.max(100) })`: zod, then `requireAdmin()`, then the service. `previewCheckoutAction` stops passing `sampleOffer?.code`.
- **UI:**
  - `src/components/site/offer-bar-strip.tsx` (new, presentational): the strip as it looks today (`bg-ink`, `Gift` icon, `CopyCode`). Used by the site and by the admin preview, so they can't drift apart.
  - `src/components/site/offer-bar.tsx`: becomes an async server component. It calls `await connection()` and then `getOfferBar()`, and renders `OfferBarStrip` or nothing. `site-shell.tsx` wraps it in `<Suspense fallback={null}>`. This is request-time, the same pattern as the course page's offer line: the clock decides expiry, and nothing reads the database at build time. One single-row query per page view.
  - `src/components/admin/offer-bar-form.tsx` (client) on `src/app/(admin)/admin/coupons/bar/page.tsx`:
    - an on/off switch;
    - a coupon select ("NEWYEAR26 · 25% · all courses · ends 15 Jan");
    - the two text fields with a character count;
    - a **live preview** of the strip at 375px width;
    - Save, then "Saved. The bar is live." or "Saved. The bar is off."
    - Warnings (not errors): the coupon works on one product only ("Write the text to match: it only works on Public Speaking"), and the coupon ends within 3 days.
  - `coupons-tabs.tsx`: a third tab, "Top bar". The coupons list shows an **"In top bar"** badge on that coupon. Switching it off asks "This coupon is in the top bar. Switching it off hides the bar." before it goes off.
  - `src/content/samples.ts`: remove `sampleOffer`. Update the comments in `src/config/brand.ts` and `src/app/(public)/page.tsx`, and remove the two home mentions.
- **Seed** (`scripts/seed.ts`, `npm run db:seed`): it reads `sampleOffer` today. It now holds the coupon values itself (`NEWYEAR26`, 25%, until 15 Jan 2027 India time) and also upserts row 1 = on, that coupon, "New Year offer:", "25% off every course". Local dev looks as it does today.

## Rules and invariants that apply
- D84: the code is advertised and copied, never applied for the learner.
- Admin text is plain text: React renders it escaped, and validation refuses markup and control characters. No `dangerouslySetInnerHTML`.
- Every admin page and action calls `requireAdmin()`; the service checks the role again.
- The price at checkout still comes only from the server. The bar is display only.
- No PII anywhere in this feature.

## Edge cases
| Case | Behaviour |
|---|---|
| Coupon expires, is switched off, or reaches max uses | The bar, the "with code" line and the suggestion disappear on the next request |
| A burst at max uses (D99 overshoot) | The bar can show for a moment after the last use; checkout refuses as today |
| Coupon limited to one course | The bar shows site-wide with the admin's text (warning in the form); "with code" and the suggestion only on that course |
| Once-per-person coupon (D106) | Can be featured. Not suggested at checkout to a learner who already used it |
| Bar turned off | Settings kept; nothing shows anywhere |
| Fresh database, no row | No bar; the admin page shows an empty form |
| Two admins save at once | The last save wins (one row) |
| 40 + 40 characters at 375px | The strip wraps onto two or three lines, with no sideways scroll (e2e check) |
| Clipboard blocked or missing | `CopyCode` already says "Copy failed, type the code" |
| Admin types `<b>`, a newline or a 41st character | Refused with a message naming the field |
| Saving "on" with a dead coupon | `coupon_unavailable`: "Pick an active coupon, or switch the bar off" |
| The bar streams in after the page shell (request-time read) | On a slow connection the page can move down by the bar's height. This is accepted for now. If it shows in testing, use `"use cache"` + `cacheTag("offer-bar")` + `cacheLife("minutes")` with `updateTag` on save. Check first that no cached read runs against the database at build time (`node_modules/next/dist/docs/01-app/01-getting-started/08-caching.md`) |

## Verification (end to end)
**Unit:** `src/modules/commerce/offer-bar.test.ts`: every validation reason; visibility at `ends_at - 1ms` (shows) and at `ends_at` (hidden), when off, and when used up; `barLastDay` across a year boundary.

**Integration (`service.int.test.ts`):** `getOfferBar` with no row, off, live and expired. `offerFor` follows the bar (off, so null). `previewCheckout` doesn't suggest a used once-per-person coupon to that learner. `saveOfferBar` refuses non-admins and dead coupons.

**E2E (`tests/e2e/offer-bar.spec.ts`, 375px and desktop):** an admin sets the bar to a test coupon with new text. Home and a course page show the text and code. Tapping the code shows "Copied" (grant `clipboard-read` and `clipboard-write` in the test context). The course page shows "Get it for ₹X with code". After the admin switches the coupon off, the bar and the line are gone. No sideways scroll. Update the e2e tests that expect `NEWYEAR26` from `sampleOffer` so they rely on the seeded bar instead.

**Commands:** `nvm use`, then `npm run db:generate && npm run db:migrate && npm run db:seed`, then `npm run lint && npm run typecheck && npm run test`, then `npx playwright test tests/e2e/offer-bar.spec.ts`.

**Analytics:** no new events (the bar holds no personal data, and copying isn't a funnel step yet).

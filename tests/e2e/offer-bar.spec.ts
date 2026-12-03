// The admin's offer bar (D104) in a real browser, against the TEST database with the fake payments adapter. Needs
// network access (the Turnstile widget on the admin login loads from Cloudflare).
//
// The bar is ONE row for the whole site, so this spec runs once (in the "desktop" project) and opens a 375px phone and
// a desktop window itself: run in both projects at once, the two copies would overwrite each other's bar. It removes the
// bar before and after, so a failed run never leaves one on every page of later tests.
import { expect, revealStreamedBoundariesAtOnce, test, type Browser, type Page } from "../support/fixtures";
import { logInAsAdmin } from "../support/admin-e2e";
import { createEmailAdmin, resetOfferBar } from "../support/e2e";

const COURSE = "python-for-beginners";
const PHONE = { width: 375, height: 667 };
const DESKTOP = { width: 1280, height: 800 };
// The longest texts allowed (40 + 40 characters): at 375px the strip must wrap, never scroll sideways.
const LEAD = "Festive season offer, for every learner:";
const HIGHLIGHT = "25% off all courses and bundles, 7 days!";

async function noSideScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

async function openWindow(browser: Browser, viewport: { width: number; height: number }): Promise<Page> {
  const phone = viewport.width < 640;
  const context = await browser.newContext({
    viewport,
    ...(phone ? { isMobile: true, hasTouch: true } : {}),
    // Tap to copy writes to the clipboard; reading it back proves the right code was copied.
    permissions: ["clipboard-read", "clipboard-write"],
  });
  await context.addInitScript(revealStreamedBoundariesAtOnce);
  return context.newPage();
}

/** Only the desktop project owns the bar: the mobile project's hooks must not delete it while this spec runs. */
const ownsTheBar = () => test.info().project.name === "desktop";

test.describe("offer bar", () => {
  test.describe.configure({ timeout: 240_000 });
  test.beforeAll(async () => {
    if (ownsTheBar()) await resetOfferBar();
  });
  test.afterAll(async () => {
    if (ownsTheBar()) await resetOfferBar();
  });

  test("an admin features a coupon with their own text; every page shows it until the coupon is switched off", async ({
    browser,
  }) => {
    test.skip(!ownsTheBar(), "one bar for the whole site: runs once in the desktop project and checks both sizes");
    expect(LEAD).toHaveLength(40);
    expect(HIGHLIGHT).toHaveLength(40);
    const code = `BAR${Date.now().toString(36).toUpperCase()}`.slice(0, 20);

    // The admin makes a coupon for every product.
    const admin = await openWindow(browser, DESKTOP);
    await logInAsAdmin(admin, createEmailAdmin());
    await admin.goto("/admin/coupons");
    const couponForm = admin.getByTestId("coupon-form");
    await couponForm.locator('input[name="code"]').fill(code);
    await couponForm.locator('input[name="value"]').fill("25");
    await couponForm.locator('input[name="endsOn"]').fill(new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10));
    await couponForm.getByRole("button", { name: "Create coupon" }).click();
    await expect(admin.getByTestId("coupon-form-message")).toContainText(`Coupon ${code} created.`);

    // ... and features it in the top bar. A 41st character is refused with a message naming the field.
    // Opened by URL, not the tab: the dev server compiles the page on its first visit, which can outlast a click's wait.
    await expect(admin.getByRole("link", { name: "Top bar" })).toHaveAttribute("href", "/admin/coupons/bar");
    await admin.goto("/admin/coupons/bar");
    const form = admin.getByTestId("offer-bar-form");
    await expect(form).toBeVisible({ timeout: 30_000 });
    const select = form.getByTestId("offer-bar-coupon");
    await select.selectOption((await select.locator("option", { hasText: code }).getAttribute("value"))!);
    const enabled = form.getByTestId("offer-bar-enabled");
    if ((await enabled.getAttribute("aria-checked")) !== "true") await enabled.click();
    await expect(enabled).toHaveAttribute("aria-checked", "true");
    await form.getByTestId("offer-bar-lead").fill(`${LEAD}x`);
    await form.getByTestId("offer-bar-highlight").fill(HIGHLIGHT);
    await expect(form.getByTestId("offer-bar-lead-count")).toHaveText("41/40");
    await form.getByTestId("offer-bar-save").click();
    await expect(form.getByTestId("offer-bar-error")).toHaveText(/^Lead text: 2 to 40 characters/);
    await form.getByTestId("offer-bar-lead").fill(LEAD);
    await expect(form.getByTestId("offer-bar-error")).toHaveCount(0);
    // The preview is the same strip learners see, at phone width.
    const preview = form.getByTestId("offer-bar-preview");
    await expect(preview).toContainText(LEAD);
    await expect(preview).toContainText(HIGHLIGHT);
    await expect(preview).toContainText(code);
    await form.getByTestId("offer-bar-save").click();
    await expect(form.getByTestId("offer-bar-message")).toHaveText("Saved. The bar is live.");

    // Learners see it on every page, at 375px and on a desktop, and tap the code to copy it.
    const learners = [await openWindow(browser, PHONE), await openWindow(browser, DESKTOP)];
    for (const page of learners) {
      await page.goto("/");
      const strip = page.getByTestId("offer-bar");
      await expect(strip).toContainText(LEAD);
      await expect(strip).toContainText(HIGHLIGHT);
      await expect(strip).toContainText(/ends \d{1,2} [A-Z][a-z]{2}/);
      await strip.getByRole("button", { name: `Copy code ${code}` }).click();
      await expect(strip).toContainText("Copied");
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(code);
      await noSideScroll(page);

      await page.goto(`/learn/${COURSE}`);
      await expect(page.getByTestId("offer-bar")).toContainText(code);
      await expect(page.getByTestId("offer-hint").filter({ visible: true }).first()).toContainText(`with code ${code}`);
      await noSideScroll(page);
    }

    // The coupons list marks it, and switching it off asks first.
    await admin.goto("/admin/coupons");
    const row = admin.getByTestId("coupon-row").filter({ hasText: code });
    await expect(row.getByTestId("coupon-in-bar")).toBeVisible();
    await row.getByTestId("coupon-active").click();
    await expect(row.getByTestId("coupon-bar-confirm")).toContainText("Switching it off hides the bar.");
    await row.getByRole("button", { name: "Switch off" }).click();
    await expect(row.getByTestId("coupon-active")).toHaveAttribute("aria-checked", "false");
    await expect(row.getByTestId("coupon-in-bar")).toHaveCount(1); // the bar is still on: it is hidden, not changed

    // The bar and the "with code" line are gone on the next request. A full load waits for the streamed parts.
    for (const page of learners) {
      await page.reload();
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await expect(page.getByTestId("offer-bar")).toHaveCount(0);
      await expect(page.getByTestId("offer-hint")).toHaveCount(0);
      await page.goto("/");
      await expect(page.getByTestId("offer-bar")).toHaveCount(0);
      await noSideScroll(page);
    }

    // The admin's form now says why the bar is hidden.
    await admin.goto("/admin/coupons/bar");
    await expect(admin.getByTestId("offer-bar-warning")).toContainText("so the bar is hidden");
  });
});

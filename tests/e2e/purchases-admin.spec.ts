// The admin purchases list (D104) in a real browser (375px "mobile" and "desktop" projects), against the TEST database
// with the fake payments adapter. Covers the whole loop: an admin makes a coupon, a learner pays with it, and the order
// shows on /admin/purchases. Needs network access (the Turnstile widget loads from Cloudflare).
import { expect, revealStreamedBoundariesAtOnce, test, type Browser, type Page } from "../support/fixtures";
import { getCourse } from "../../src/modules/catalog/courses";
import { logInAsAdmin } from "../support/admin-e2e";
import { enterCode, requestCode } from "../support/chat-e2e";
import { createEmailAdmin, newLearnerPhone } from "../support/e2e";

const COURSE = "sustainability-esg";

async function noSideScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

/** The admin in their own browser context, so the learner's session in `page` stays separate. */
async function adminPage(browser: Browser, viewport: { width: number; height: number } | null): Promise<Page> {
  const context = await browser.newContext(viewport ? { viewport } : {});
  await context.addInitScript(revealStreamedBoundariesAtOnce);
  const page = await context.newPage();
  await logInAsAdmin(page, createEmailAdmin());
  return page;
}

test.describe("admin purchases", () => {
  test.describe.configure({ timeout: 180_000 });

  test("an admin's coupon is used at checkout, and the paid order shows on Purchases with its coupon", async ({
    page,
    browser,
  }) => {
    const code = `PUR${Date.now().toString(36).toUpperCase()}`.slice(0, 20);
    const admin = await adminPage(browser, page.viewportSize());

    // The admin makes a 10% coupon.
    await admin.goto("/admin/coupons");
    const form = admin.getByTestId("coupon-form");
    await form.locator('input[name="code"]').fill(code);
    await form.locator('input[name="value"]').fill("10");
    await form.locator('input[name="endsOn"]').fill(new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10));
    await form.getByRole("button", { name: "Create coupon" }).click();
    await expect(admin.getByTestId("coupon-form-message")).toContainText(`Coupon ${code} created.`);

    // A learner pays with it (the fake gateway succeeds at once).
    const course = getCourse(COURSE)!;
    await page.goto(`/login?next=${encodeURIComponent(`/learn/${course.slug}`)}`);
    await enterCode(page, await requestCode(page, newLearnerPhone()));
    await expect(page).toHaveURL(new RegExp(`/learn/${course.slug}$`), { timeout: 15_000 });
    const dialog = page.getByRole("dialog");
    const unlock = page.getByRole("button", { name: "Unlock full course" }).filter({ visible: true }).first();
    await expect(async () => {
      if (!(await dialog.isVisible())) await unlock.click({ timeout: 2000 });
      await expect(dialog).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 20_000 });
    await expect(page.getByTestId("checkout-pay")).toBeVisible({ timeout: 15_000 });
    const buyer = page.getByTestId("checkout-buyer");
    await buyer.getByLabel("Full name").fill("Asha Verma");
    await buyer.getByLabel("Email").fill("asha@example.com");
    await page.getByTestId("coupon-input").fill(code.toLowerCase());
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(page.getByTestId("checkout-coupon-line")).toBeVisible();
    await page.getByTestId("checkout-pay").click();
    await expect(page.getByTestId("checkout-success")).toBeVisible({ timeout: 20_000 });

    // The admin finds the order by its coupon code.
    await admin.goto("/admin/purchases");
    await expect(admin.getByRole("heading", { name: "Purchases", level: 1 })).toBeVisible();
    await noSideScroll(admin);
    await admin.getByLabel("Search by payment id, Razorpay order id or coupon code").fill(code.toLowerCase());
    await admin.getByRole("button", { name: "Search", exact: true }).click();
    await expect(admin).toHaveURL(/\/admin\/purchases\?q=/);
    const rows = admin.getByTestId("purchase-row");
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText(course.title);
    await expect(rows.first()).toContainText("Asha Verma");
    await expect(rows.first()).toContainText("Paid");
    await expect(rows.first()).toContainText(code);
    await noSideScroll(admin);

    // The status filter keeps the search; this paid order is not pending.
    await admin.getByRole("link", { name: "Pending", exact: true }).click();
    await expect(admin).toHaveURL(/status=created/);
    await expect(admin.getByText("No purchases match these filters")).toBeVisible();
  });
});

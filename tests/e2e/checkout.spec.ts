// Buying courses and bundles in a real browser (375px "mobile" and "desktop" projects), against the TEST database, with
// the fake payments adapter: the hosted checkout "succeeds" at once and the server confirms it like a real one.
// Needs network access: the invisible Cloudflare Turnstile widget (dummy keys) loads from Cloudflare.
import { expect, revealStreamedBoundariesAtOnce, test, type Browser, type Page } from "../support/fixtures";
import { BUNDLES, getCourse } from "../../src/modules/catalog/courses";
import { enterCode, requestCode } from "../support/chat-e2e";
import { e2eAdminPhone, latestOtp, newLearnerPhone } from "../support/e2e";

const BUNDLE = BUNDLES[0]!;
const COURSE = BUNDLE.courseSlugs[0]!;
const OTHER_COURSE = "sustainability-esg"; // in no sample bundle

async function noSideScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

/** The visible "Unlock full course" button: the header one on desktop, the sticky bar on phones. */
const unlockButton = (page: Page) =>
  page.getByRole("button", { name: "Unlock full course" }).filter({ visible: true }).first();

async function signIn(page: Page, next: string, phone = newLearnerPhone()) {
  await page.goto(`/login?next=${encodeURIComponent(next)}`);
  const code = await requestCode(page, phone);
  await enterCode(page, code);
  return phone;
}

/** The buyer's name and email on the order screen (D101, D102): a new learner has neither yet. */
async function fillDetails(page: Page, name = "Asha Verma", email = "asha@example.com") {
  const buyer = page.getByTestId("checkout-buyer");
  await buyer.getByLabel("Full name").fill(name);
  await buyer.getByLabel("Email").fill(email);
}

async function openCheckout(page: Page) {
  // A click before hydration does nothing: retry until the dialog shows. Click only while it is not open yet: the
  // dialog's code loads on demand and can take over 2s, and a second click would land on its backdrop.
  const dialog = page.getByRole("dialog");
  await expect(async () => {
    if (!(await dialog.isVisible())) await unlockButton(page).click({ timeout: 2000 });
    await expect(dialog).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  await expect(page.getByTestId("checkout-pay")).toBeVisible({ timeout: 15_000 });
  if (await page.getByTestId("checkout-buyer").getByLabel("Full name").isVisible()) await fillDetails(page);
}

/**
 * Logged out (D102): Continue checks the details and sends the OTP. The invisible bot check sometimes needs a second try,
 * as in requestCode. Returns the code from the test SMS log.
 */
async function continueToCode(page: Page, phone: string): Promise<string> {
  await page.waitForFunction(() => "turnstile" in window);
  const codeInput = page.getByLabel("6-digit code");
  const botCheckError = page.getByText("We could not verify you are human");
  for (let attempt = 0; attempt < 5; attempt++) {
    await page.getByTestId("checkout-continue").click();
    const outcome = await Promise.race([
      codeInput.waitFor({ state: "visible", timeout: 15_000 }).then(() => "code"),
      botCheckError.waitFor({ state: "visible", timeout: 15_000 }).then(() => "bot-check"),
    ]);
    if (outcome === "code") return latestOtp(phone);
    await page.waitForTimeout(800);
  }
  throw new Error("the bot check never produced a token");
}

test.describe("checkout", () => {
  test.describe.configure({ timeout: 180_000 });

  test("a logged-out learner taps Buy, gives name, email and mobile on one screen, enters the code and owns the course @smoke", async ({
    page,
  }) => {
    const course = getCourse(OTHER_COURSE)!;
    await page.goto(`/learn/${course.slug}`);
    // A click before hydration does nothing: retry until the dialog shows.
    await expect(async () => {
      await unlockButton(page).click({ timeout: 2000 });
      await expect(page.getByRole("dialog")).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 20_000 });

    // D102: one order screen with the price and the buyer's name, email and mobile; nothing else before the OTP.
    const buyer = page.getByTestId("checkout-buyer");
    await expect(buyer).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("checkout-total")).toHaveText(`₹${course.price.toLocaleString("en-IN")}`);
    await expect(page.getByTestId("checkout-continue")).toBeDisabled();
    await noSideScroll(page);

    // A name that is not a name is refused before any SMS is sent, with a fixed message.
    const phone = newLearnerPhone();
    await fillDetails(page, "Asha123", "asha@example.com");
    await buyer.getByLabel("Mobile number").fill(phone);
    await page.getByTestId("checkout-continue").click();
    await expect(buyer.getByRole("alert")).toHaveText("Please enter your name using letters only (up to 30).");
    await expect(page.getByLabel("6-digit code")).toHaveCount(0);

    // The OTP inside the popup; a good code opens the payment straight away (the fake one succeeds at once).
    await fillDetails(page);
    const code = await continueToCode(page, phone);
    await expect(page.getByTestId("checkout-code")).toContainText(`+91 ${phone}`);
    await noSideScroll(page);
    await expect(page.getByText("Demo checkout")).toHaveCount(0);
    await page.getByLabel("6-digit code").fill(code);
    await expect(page.getByTestId("checkout-success")).toBeVisible({ timeout: 20_000 });
    await expect(page).toHaveURL(new RegExp(`/learn/${course.slug}$`));

    await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByText("Course progress")).toBeVisible();
    await expect(unlockButton(page)).toHaveCount(0);

    await page.goto("/learn");
    const card = page.getByRole("article").filter({ hasText: course.title });
    await expect(card).toContainText("Enrolled", { timeout: 15_000 });

    await page.goto("/my-self");
    await expect(page.getByRole("heading", { name: "Enrolled courses" })).toBeVisible();
    await expect(page.getByRole("article").filter({ hasText: course.title }).first()).toContainText("Enrolled");
  });

  test("a course card's Buy now opens the order step in place; the rest of the card opens the course page", async ({
    page,
  }) => {
    const course = getCourse(OTHER_COURSE)!;
    await page.goto("/learn");
    const card = page.getByRole("article").filter({ hasText: course.title });

    // A click before hydration does nothing: retry until the dialog shows.
    await expect(async () => {
      await card.getByRole("button", { name: `Buy ${course.title}` }).click({ timeout: 2000 });
      await expect(page.getByRole("dialog")).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 20_000 });
    await expect(page.getByTestId("checkout-total")).toHaveText(`₹${course.price.toLocaleString("en-IN")}`, {
      timeout: 15_000,
    });
    await expect(page).toHaveURL(/\/learn$/);
    await noSideScroll(page);

    await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // Anywhere else on the card (here the coloured band at the top) goes to the course page.
    await card.click({ position: { x: 24, y: 24 } });
    await expect(page).toHaveURL(new RegExp(`/learn/${course.slug}$`), { timeout: 15_000 });
  });

  test("the bundle card lists every course, and paying unlocks them all", async ({ page }) => {
    await signIn(page, `/learn/${COURSE}`);
    await expect(page).toHaveURL(new RegExp(`/learn/${COURSE}$`), { timeout: 15_000 });

    const bundleCard = page.getByTestId("bundle-card").filter({ hasText: BUNDLE.title });
    await expect(bundleCard).toBeVisible({ timeout: 15_000 });
    await noSideScroll(page);
    await expect(async () => {
      await bundleCard.getByRole("button", { name: "Get the bundle" }).click({ timeout: 2000 });
      await expect(page.getByRole("dialog")).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 20_000 });

    const dialog = page.getByRole("dialog");
    await expect(page.getByTestId("checkout-pay")).toBeVisible({ timeout: 15_000 });
    await expect(page.getByTestId("checkout-pay")).toBeDisabled(); // a new learner: name and email first (D101)
    await fillDetails(page);
    for (const slug of BUNDLE.courseSlugs) await expect(dialog).toContainText(getCourse(slug)!.title);
    await expect(page.getByTestId("checkout-total")).toHaveText(`₹${BUNDLE.price.toLocaleString("en-IN")}`);
    await noSideScroll(page);
    await page.getByTestId("checkout-pay").click();
    await expect(page.getByTestId("checkout-success")).toBeVisible({ timeout: 20_000 });

    await page.goto("/my-self");
    for (const slug of BUNDLE.courseSlugs) {
      await expect(
        page
          .getByRole("article")
          .filter({ hasText: getCourse(slug)!.title })
          .first(),
      ).toContainText("Enrolled", { timeout: 15_000 });
    }
  });

  test("a bad coupon shows its message; an admin's coupon lowers the total; switched off, it is refused", async ({
    page,
    browser,
  }, testInfo) => {
    test.skip(testInfo.repeatEachIndex > 0, "the admin number for this spec has one round only");
    const code = `E2E${Date.now().toString(36).toUpperCase()}`.slice(0, 20);
    const admin = await adminPage(browser, testInfo.project.name, testInfo.retry);
    await admin.goto("/admin/coupons");
    await expect(admin.getByRole("heading", { name: "Coupons", level: 1 })).toBeVisible();
    await noSideScroll(admin);

    const form = admin.getByTestId("coupon-form");
    await form.locator('input[name="code"]').fill(code);
    await form.locator('input[name="value"]').fill("10");
    await form.locator('input[name="endsOn"]').fill(new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10));
    await form.getByRole("button", { name: "Create coupon" }).click();
    await expect(admin.getByTestId("coupon-form-message")).toContainText(`Coupon ${code} created.`);
    const row = admin.getByTestId("coupon-row").filter({ hasText: code });
    await expect(row).toBeVisible();
    await noSideScroll(admin);

    const course = getCourse(COURSE)!;
    await signIn(page, `/learn/${course.slug}`);
    await expect(page).toHaveURL(new RegExp(`/learn/${course.slug}$`), { timeout: 15_000 });
    await openCheckout(page);
    await page.getByTestId("coupon-input").fill("NOPE1234");
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(page.getByTestId("coupon-message")).toHaveText("That code isn't valid.");

    await page.getByTestId("coupon-input").fill(code.toLowerCase());
    await page.getByRole("button", { name: "Apply", exact: true }).click();
    await expect(page.getByTestId("checkout-coupon-line")).toBeVisible();
    const discounted = (course.price * 100 - Math.floor(course.price * 10)) / 100;
    const shown = discounted.toLocaleString("en-IN", {
      minimumFractionDigits: Number.isInteger(discounted) ? 0 : 2,
      maximumFractionDigits: 2,
    });
    await expect(page.getByTestId("checkout-total")).toHaveText(`₹${shown}`);

    // The admin switches it off between Apply and Pay: Pay refuses it and the total goes back.
    await row.getByTestId("coupon-active").click();
    await expect(row.getByTestId("coupon-active")).toHaveAttribute("aria-checked", "false");
    await page.getByTestId("checkout-pay").click();
    await expect(page.getByTestId("coupon-message")).toHaveText("That code isn't valid.");
    await expect(page.getByTestId("checkout-total")).toHaveText(`₹${course.price.toLocaleString("en-IN")}`);
    // Pay saved the details first, so the order screen now shows where the receipt goes instead of the fields.
    await expect(page.getByTestId("checkout-receipt-to")).toContainText("asha@example.com");
  });
});

async function adminPage(browser: Browser, projectName: string, retry: number): Promise<Page> {
  const context = await browser.newContext();
  await context.addInitScript(revealStreamedBoundariesAtOnce);
  const page = await context.newPage();
  // Slot 6 is this spec's own: slots 0-5 belong to the auth, callbacks and admin specs (see E2E_ADMIN_PHONES).
  await signIn(page, "/admin/coupons", e2eAdminPhone(projectName, 6, retry));
  return page;
}

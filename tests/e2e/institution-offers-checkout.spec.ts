// Institution codes at checkout (D105, E15-S3 and S6) in a real browser at 375px ("mobile") and desktop, against the TEST
// database with the fake payments adapter. Needs network access (the Turnstile widget loads from Cloudflare).
import { expect, test, type Page } from "../support/fixtures";
import { getCourse } from "../../src/modules/catalog/courses";
import { enterCode, requestCode } from "../support/chat-e2e";
import { createOfferCodes, latestOtp, newLearnerPhone } from "../support/e2e";

const COURSE = "sustainability-esg";
const OTHER_COURSE = "python-for-beginners";

async function noSideScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

const unlockButton = (page: Page) =>
  page.getByRole("button", { name: "Unlock full course" }).filter({ visible: true }).first();

async function openCheckout(page: Page) {
  const dialog = page.getByRole("dialog");
  await expect(async () => {
    if (!(await dialog.isVisible())) await unlockButton(page).click({ timeout: 2000 });
    await expect(dialog).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 20_000 });
  await expect(page.getByTestId("checkout-buyer")).toBeVisible({ timeout: 15_000 });
}

async function applyCode(page: Page, code?: string) {
  if (code) await page.getByTestId("coupon-input").fill(code);
  await page.getByRole("button", { name: "Apply", exact: true }).click();
}

/** Logged out: Continue sends the OTP (the invisible bot check sometimes needs a second try). */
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

test.describe("institution codes at checkout", () => {
  test.describe.configure({ timeout: 180_000 });

  test("a QR link fills in a Free code; the student taps Apply, logs in and enrols without the payment page", async ({
    page,
  }) => {
    const course = getCourse(COURSE)!;
    const [code] = await createOfferCodes({ kind: "free", value: 0, products: [`course:${COURSE}`], count: 1 });

    // The slip's QR link: the code is kept for the checkout and taken out of the address bar.
    await page.goto(`/learn/${course.slug}?code=${encodeURIComponent(code!)}`);
    await expect(page.getByTestId("offer-code-saved")).toContainText(code!);
    await expect(page).toHaveURL(new RegExp(`/learn/${course.slug}$`));
    await noSideScroll(page);

    await openCheckout(page);
    await expect(page.getByTestId("coupon-input")).toHaveValue(code!); // filled in, not applied
    await expect(page.getByTestId("checkout-total")).toHaveText(`₹${course.price.toLocaleString("en-IN")}`);
    await applyCode(page);
    await expect(page.getByTestId("checkout-total")).toHaveText("₹0");
    await expect(page.getByTestId("checkout-free-note")).toBeVisible();
    await noSideScroll(page);

    // Logged out: name, email and mobile, then the OTP, then straight to enrolled (no payment page).
    const buyer = page.getByTestId("checkout-buyer");
    await buyer.getByLabel("Full name").fill("Asha Verma");
    await buyer.getByLabel("Email").fill("asha@example.com");
    const phone = newLearnerPhone();
    await buyer.getByLabel("Mobile number").fill(phone);
    const otp = await continueToCode(page, phone);
    await page.getByLabel("6-digit code").fill(otp);
    await expect(page.getByTestId("checkout-success")).toBeVisible({ timeout: 20_000 });

    await page.getByRole("button", { name: "Close", exact: true }).click();
    await expect(unlockButton(page)).toHaveCount(0);
    await page.goto("/my-self");
    await expect(page.getByRole("article").filter({ hasText: course.title }).first()).toContainText("Enrolled", {
      timeout: 15_000,
    });
  });

  test("a logged-in student sees each refusal's message, then enrols for free with a fresh code", async ({ page }) => {
    const [used, fresh] = await createOfferCodes({ kind: "free", value: 0, products: null, count: 2 });
    const [wrongCourse] = await createOfferCodes({
      kind: "percent",
      value: 40,
      products: [`course:${OTHER_COURSE}`],
      count: 1,
    });

    // Another student uses the first code.
    const other = await page.context().browser()!.newContext({ viewport: page.viewportSize() });
    const otherPage = await other.newPage();
    await otherPage.goto(`/login?next=${encodeURIComponent(`/learn/${OTHER_COURSE}`)}`);
    await enterCode(otherPage, await requestCode(otherPage, newLearnerPhone()));
    await expect(otherPage).toHaveURL(new RegExp(`/learn/${OTHER_COURSE}$`), { timeout: 15_000 });
    await openCheckout(otherPage);
    await otherPage.getByTestId("checkout-buyer").getByLabel("Full name").fill("Ravi Kumar");
    await otherPage.getByTestId("checkout-buyer").getByLabel("Email").fill("ravi@example.com");
    await applyCode(otherPage, used!);
    await otherPage.getByTestId("checkout-enrol-free").click();
    await expect(otherPage.getByTestId("checkout-success")).toBeVisible({ timeout: 20_000 });
    await other.close();

    // This student: logged in, on another course.
    const course = getCourse(COURSE)!;
    await page.goto(`/login?next=${encodeURIComponent(`/learn/${course.slug}`)}`);
    await enterCode(page, await requestCode(page, newLearnerPhone()));
    await expect(page).toHaveURL(new RegExp(`/learn/${course.slug}$`), { timeout: 15_000 });
    await openCheckout(page);
    const buyer = page.getByTestId("checkout-buyer");
    await buyer.getByLabel("Full name").fill("Asha Verma");
    await buyer.getByLabel("Email").fill("asha@example.com");

    const message = page.getByTestId("coupon-message");
    await applyCode(page, used!.toLowerCase());
    await expect(message).toHaveText("This code has already been used.");
    await applyCode(page, wrongCourse!);
    await expect(message).toHaveText("That code doesn't work on this course.");
    await applyCode(page, "NOPE-ZZZZZZ");
    await expect(message).toHaveText("That code isn't valid.");

    // Typed without the dash and in lower case: accepted, ₹0, "Enrol for free".
    await applyCode(page, fresh!.replace("-", "").toLowerCase());
    await expect(page.getByTestId("checkout-total")).toHaveText("₹0");
    await expect(page.getByTestId("checkout-pay")).toHaveCount(0);
    await noSideScroll(page);
    await page.getByTestId("checkout-enrol-free").click();
    await expect(page.getByTestId("checkout-success")).toBeVisible({ timeout: 20_000 });
  });
});

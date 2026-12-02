// Institution offers, admin side (D101, E15-S2, S4, S5), in a real browser at 375px ("mobile") and desktop, against the
// TEST database. Needs network access (the Turnstile widget on the admin login loads from Cloudflare).
import { expect, test, type Page } from "../support/fixtures";
import { getCourse } from "../../src/modules/catalog/courses";
import { logInAsAdmin } from "../support/admin-e2e";
import { createEmailAdmin } from "../support/e2e";

const COURSE = "sustainability-esg";

async function noSideScroll(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
}

/** YYYY-MM-DD in India time, `days` from today. */
const istDay = (days: number) => new Date(Date.now() + 5.5 * 3600e3 + days * 864e5).toISOString().slice(0, 10);

test.describe("institution offers (admin)", () => {
  test.describe.configure({ timeout: 180_000 });

  test("an admin creates an offer from the form, prints slips, cancels a code, pauses it and finds a code", async ({
    page,
  }) => {
    const institution = `E2E School ${Date.now().toString(36)}`;
    const course = getCourse(COURSE)!;
    await logInAsAdmin(page, createEmailAdmin());

    // From the coupons section to the new offer form.
    await page.goto("/admin/coupons");
    await page.getByRole("link", { name: "Institution offers" }).click();
    await expect(page.getByRole("heading", { name: "Institution offers", level: 1 })).toBeVisible();
    await page.getByRole("link", { name: "New institution offer" }).click();
    await expect(page.getByRole("heading", { name: "New institution offer", level: 1 })).toBeVisible();
    await noSideScroll(page);

    // A friendly message instead of a save when something is missing.
    const form = page.getByTestId("offer-form");
    await form.getByRole("button", { name: "Create offer and codes" }).click();
    await expect(page.getByTestId("offer-form-error").first()).toContainText("institution's name");

    await form.getByLabel("Institution name").fill(institution);
    await expect(form.locator('input[name="codePrefix"]')).toHaveValue("E2ESCH");
    await form.getByLabel("Percent off").fill("40");
    await form.getByText("Selected courses", { exact: true }).click();
    await form.getByRole("checkbox", { name: course.title, exact: true }).check();
    await form.locator('input[name="endsOn"]').fill(istDay(7));
    await form.locator('input[name="count"]').fill("3");
    await expect(page.getByTestId("offer-summary")).toContainText(
      `3 students of ${institution} get 40% off on ${course.title}`,
    );
    await expect(page.getByTestId("offer-summary")).toContainText(
      "Each student gets their own code, which works once.",
    );
    await form.getByRole("button", { name: "Create offer and codes" }).click();

    // Straight to the offer page with the downloads.
    await expect(page).toHaveURL(/\/admin\/coupons\/offers\/[0-9a-f-]{36}$/, { timeout: 20_000 });
    await expect(page.getByRole("heading", { name: institution, level: 1 })).toBeVisible();
    await expect(page.getByTestId("offer-stat-used")).toHaveText("0 of 3");
    await expect(page.getByTestId("offer-slips")).toBeVisible();
    await expect(page.getByTestId("offer-csv")).toBeVisible();
    const rows = page.getByTestId("offer-code-row");
    await expect(rows).toHaveCount(3);
    await noSideScroll(page);
    const firstCode = (await rows.first().locator(".font-mono").textContent())!.trim();
    expect(firstCode).toMatch(/^E2ESCH-[2-9A-HJKMNP-Z]{6}$/);

    // The CSV downloads as a file.
    const download = page.waitForEvent("download");
    await page.getByTestId("offer-csv").click();
    expect((await download).suggestedFilename()).toBe("e2esch-codes.csv");

    // Slips: one per code with a QR code; the admin shell is hidden in print.
    const slipsHref = await page.getByTestId("offer-slips").getAttribute("href");
    const slips = await page.context().newPage();
    await slips.goto(slipsHref!);
    await expect(slips.getByTestId("slip")).toHaveCount(3);
    await expect(slips.getByRole("img", { name: `QR code for ${firstCode}` })).toBeVisible();
    await expect(slips.getByTestId("slip").first()).toContainText(institution);
    await slips.emulateMedia({ media: "print" });
    await expect(slips.getByTestId("slips-print")).toBeHidden();
    await slips.close();

    // Cancel a lost slip's code.
    await rows.first().getByTestId("code-cancel").click();
    await rows.first().getByTestId("code-cancel-confirm").click();
    await expect(rows.first().getByTestId("code-state")).toHaveText("Cancelled");

    // Pause and resume the whole offer.
    const pause = page.getByTestId("offer-pause");
    await pause.click();
    await expect(page.getByTestId("offer-state").first()).toHaveText("Paused");
    await expect(pause).toHaveText("Resume offer");
    await pause.click();
    await expect(page.getByTestId("offer-state").first()).toHaveText("Active", { timeout: 10_000 });
    await expect(pause).toHaveText("Pause offer");

    // The list finds the offer by name, and a single code (typed without the dash) with its state.
    await page.goto("/admin/coupons/offers");
    await page.getByLabel("Search by institution name or code").fill(institution.toLowerCase());
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page.getByTestId("offer-row")).toHaveCount(1);
    await expect(page.getByTestId("offer-used")).toHaveText("Used 0 of 3");
    await page.getByLabel("Search by institution name or code").fill(firstCode.replace("-", "").toLowerCase());
    await page.getByRole("button", { name: "Search", exact: true }).click();
    await expect(page.getByTestId("code-match")).toContainText(firstCode);
    await expect(page.getByTestId("code-match").getByTestId("code-state")).toHaveText("Cancelled");
    await noSideScroll(page);
  });
});

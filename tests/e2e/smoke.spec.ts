import { expect, test } from "../support/fixtures";

test("home loads and the discovery CTA is visible @smoke", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("link", { name: /start with/i }).first()).toBeVisible();
});

test("no horizontal scroll on the home page @smoke", async ({ page }) => {
  await page.goto("/");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

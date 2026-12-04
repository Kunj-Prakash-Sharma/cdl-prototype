// Logging in at /admin/login with an email admin (D77), shared by the admin specs. Email admins are made with the real
// script (createEmailAdmin in ./e2e), so a spec needs none of the few e2e admin phone numbers.
import { expect, type Page } from "./fixtures";

export const WRONG = "That email or password is not right.";

/** Fills the form and submits. The invisible bot check can be slow to start, so a "not verified" answer is retried. */
export async function logInAs(page: Page, email: string, password: string) {
  await page.waitForFunction(() => "turnstile" in window);
  await page.getByLabel("Email").fill(email);
  const submit = page.getByRole("button", { name: "Log in" });
  const botCheckError = page.getByText("We could not verify you are human");
  for (let attempt = 0; attempt < 5; attempt++) {
    await page.getByLabel("Password").fill(password);
    await submit.click();
    const outcome = await Promise.race([
      page.waitForURL(/\/admin\/(?!login)/, { timeout: 15_000 }).then(() => "in"),
      page
        .getByText(WRONG)
        .waitFor({ state: "visible", timeout: 15_000 })
        .then(() => "wrong"),
      botCheckError.waitFor({ state: "visible", timeout: 15_000 }).then(() => "bot-check"),
    ]);
    if (outcome !== "bot-check") return;
    await page.waitForTimeout(800);
  }
  throw new Error("the bot check never produced a token");
}

/** Opens /admin/login and logs this email admin in; ends on the admin landing page. */
export async function logInAsAdmin(page: Page, admin: { email: string; password: string }) {
  await page.goto("/admin/login");
  await logInAs(page, admin.email, admin.password);
  await expect(page).toHaveURL(/\/admin\/(?!login)/);
}

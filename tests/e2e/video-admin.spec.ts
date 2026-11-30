// Video on real courses (docs/specs/video.md), in a real browser against the TEST database with the FAKE video provider
// (playwright.config.ts forces it, so no test ever touches real storage). Covers the catalog (sample courses faded, real
// ones first), the admin Courses pages (add, rename, publish needs a video, reorder) and the learner page for a real
// course with no published lessons. The real upload and playback are hand-tested against the dev bucket.
// Needs network access (Turnstile) for the admin login.
import { expect, test } from "@playwright/test";
import { enterCode, requestCode } from "../support/chat-e2e";
import { e2eAdminPhone } from "../support/e2e";

test.describe("video: catalog and admin lessons", () => {
  test.describe.configure({ timeout: 120_000 });
  test.use({ actionTimeout: 15_000 });

  test("the catalog fades the sample courses and lists the real ones first", async ({ page }) => {
    await page.goto("/learn");
    const cards = page.getByRole("link", { name: /.+/ }).filter({ has: page.locator("h3") });
    await expect(page.getByTestId("sample-badge")).toHaveCount(9);
    await expect(cards.first()).toContainText("Interview Modules");
    await expect(cards.nth(1)).toContainText("Resume Masterclass Modules");
    await expect(cards.first().getByTestId("sample-badge")).toHaveCount(0);
  });

  test("a real course with no published lessons says so; a sample course keeps the demo page", async ({ page }) => {
    await page.goto("/learn/interview-modules");
    await expect(page.getByText("Lessons for this course are coming soon.")).toBeVisible();
    await page.goto("/learn/communication-storytelling");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Storytelling");
  });

  test("an admin adds a lesson, renames it, cannot publish without a video, and reorders", async ({
    page,
  }, testInfo) => {
    // Index 0 and 1 of each project are used by the auth and callbacks specs; this one takes the next.
    const phone = e2eAdminPhone(testInfo.project.name, testInfo.repeatEachIndex + 2);
    await page.goto("/login?next=%2Fadmin%2Fcourses");
    await enterCode(page, await requestCode(page, phone));
    await expect(page).toHaveURL(/\/admin\/courses$/, { timeout: 15_000 });
    await expect(page.getByTestId("admin-courses")).toContainText("Interview Modules");
    // Each project works on its own course, so the two projects running at the same time do not count each other's lessons.
    const courseTitle = testInfo.project.name === "mobile" ? "Resume Masterclass Modules" : "Interview Modules";
    await page.getByRole("link", { name: new RegExp(courseTitle) }).click();
    await expect(page.getByTestId("admin-course-title")).toHaveText(courseTitle);

    const stamp = `E2E ${Date.now()}`;
    const cards = page.getByTestId("admin-lesson");
    const before = await cards.count();
    const addLesson = async (title: string) => {
      await page.locator("#new-lesson-title").fill(title);
      await page.locator("#new-lesson-description").fill("A description that is long enough to be saved.");
      await page.locator("#new-lesson-skills").fill("Testing, End to end");
      await page.getByRole("button", { name: "Add lesson" }).click();
    };
    await addLesson(`${stamp} one`);
    await expect(cards).toHaveCount(before + 1); // wait for the add to finish: the form clears itself when it does
    await addLesson(`${stamp} two`);
    await expect(cards).toHaveCount(before + 2);
    // The two new lessons are the last two cards. Address them by position: a card's text changes while it is renamed.
    const first = cards.nth(before);
    const second = cards.nth(before + 1);
    await expect(first.getByTestId("admin-lesson-title")).toHaveText(`${stamp} one`);
    await expect(first.getByTestId("admin-lesson-published")).toHaveText("Draft");
    await expect(first.getByTestId("admin-lesson-video")).toHaveText("No video");

    // Publishing needs a ready video.
    await first.getByTestId("admin-lesson-publish").click();
    await expect(first.getByTestId("admin-lesson-error")).toContainText("Upload a video first");

    // Rename.
    await first.getByRole("button", { name: /^Rename/ }).click();
    await first.getByLabel("Lesson title").fill(`${stamp} renamed`);
    await first.getByRole("button", { name: "Save title" }).click();
    await expect(first.getByTestId("admin-lesson-title")).toHaveText(`${stamp} renamed`);

    // Move the second one up: it takes the first one's place.
    await second.getByRole("button", { name: /^Move .* up$/ }).click();
    await expect(cards.nth(before).getByTestId("admin-lesson-title")).toHaveText(`${stamp} two`);
    await expect(cards.nth(before + 1).getByTestId("admin-lesson-title")).toHaveText(`${stamp} renamed`);

    // Remove asks first. Escape closes the dialog and focus goes back to the Remove button; Tab stays inside the dialog.
    const renamed = cards.nth(before + 1);
    const removeButton = renamed.getByRole("button", { name: /^Remove/ });
    await removeButton.click();
    const dialog = page.getByRole("dialog", { name: "Remove this lesson?" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText(`${stamp} renamed`);
    await expect(dialog.getByRole("button", { name: "Cancel" })).toBeFocused();
    for (let i = 0; i < 5; i++) {
      await page.keyboard.press("Tab");
      await expect(dialog.locator(":focus")).toHaveCount(1);
    }
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(removeButton).toBeFocused();
    await expect(cards).toHaveCount(before + 2); // nothing was removed

    await removeButton.click();
    await dialog.getByRole("button", { name: "Remove lesson" }).click();
    await expect(cards).toHaveCount(before + 1);
    await expect(page.getByText(`${stamp} renamed`)).toHaveCount(0);
  });
});

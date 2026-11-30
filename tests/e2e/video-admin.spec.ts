// Video on real courses (docs/specs/video.md), in a real browser against the TEST database with the FAKE video provider
// (playwright.config.ts forces it, so no test ever touches real storage). Covers the catalog (sample courses faded, real
// ones first), the admin Courses pages (add, rename, publish needs a video, reorder) and the learner page for a real
// course with no published lessons. The real upload and playback are hand-tested against the dev bucket.
// Needs network access (Turnstile) for the admin login.
import { expect, test } from "@playwright/test";
import { enterCode, requestCode } from "../support/chat-e2e";
import { e2eAdminPhone, seedVideoHistory } from "../support/e2e";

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

    // Course page text: the dialog opens with the text learners see now; empty fields show errors and move focus;
    // a valid save is kept after a reload; Escape returns focus to the button.
    const editPage = page.getByRole("button", { name: "Edit course page" });
    const pageDialog = page.getByRole("dialog", { name: "Course page" });
    await editPage.click();
    await expect(pageDialog.getByLabel("Course description")).not.toHaveValue("");
    await expect(pageDialog.getByLabel("What you'll learn")).not.toHaveValue("");
    await pageDialog.getByLabel("Course description").fill("too short");
    await pageDialog.getByLabel("What you'll learn").fill("");
    await pageDialog.getByRole("button", { name: "Save" }).click();
    await expect(pageDialog.getByText(/Write at least 20 characters/)).toBeVisible();
    await expect(pageDialog.getByText("Add at least one line.")).toBeVisible();
    await expect(pageDialog.getByLabel("Course description")).toBeFocused();
    await pageDialog.getByLabel("Course description").fill(`A real description of ${courseTitle} for the e2e test.`);
    await pageDialog.getByLabel("What you'll learn").fill("Answer questions calmly\n\nPrepare a short story ");
    await pageDialog.getByRole("button", { name: "Save" }).click();
    await expect(pageDialog).toBeHidden();
    await expect(editPage).toBeFocused();
    await page.reload();
    await editPage.click();
    await expect(pageDialog.getByLabel("Course description")).toHaveValue(`A real description of ${courseTitle} for the e2e test.`);
    await expect(pageDialog.getByLabel("What you'll learn")).toHaveValue("Answer questions calmly\nPrepare a short story");
    await expect(pageDialog.getByText(/currently see the placeholder/)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(pageDialog).toBeHidden();
    await expect(editPage).toBeFocused();

    const stamp = `E2E ${Date.now()}`;
    const cards = page.getByTestId("admin-lesson");
    const before = await cards.count();
    const addButton = page.getByRole("button", { name: "Add lesson", exact: true });
    const addDialog = page.getByRole("dialog", { name: "Add lesson" });
    const submitAdd = addDialog.getByRole("button", { name: "Add lesson", exact: true });

    // An empty Save shows errors next to the fields and moves focus to the first one.
    await addButton.click();
    await expect(addDialog).toBeVisible();
    await submitAdd.click();
    await expect(addDialog.getByText("Enter a title.")).toBeVisible();
    await expect(addDialog.getByText(/Write at least 20 characters/)).toBeVisible();
    await expect(addDialog.getByText("Add at least one skill.")).toBeVisible();
    await expect(addDialog.getByLabel("Title")).toBeFocused();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    const box = await addDialog.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(page.viewportSize()!.width);

    // Suggested skills start ticked. Unticking one is remembered while the text keeps changing; own skills can be added.
    await addDialog.getByLabel("Title").fill(`${stamp} one`);
    await addDialog.getByLabel("Description").fill("Practice answering interview questions with confident posture.");
    const interview = addDialog.getByRole("button", { name: "Interview skills", exact: true });
    const bodyLanguage = addDialog.getByRole("button", { name: "Body language", exact: true });
    await expect(interview).toHaveAttribute("aria-pressed", "true");
    await expect(bodyLanguage).toHaveAttribute("aria-pressed", "true");
    await interview.click();
    await expect(interview).toHaveAttribute("aria-pressed", "false");
    await addDialog.getByLabel("Description").fill("Practice answering interview questions with confident posture and a calm voice.");
    await expect(interview).toHaveAttribute("aria-pressed", "false"); // still off: the admin said no
    await expect(bodyLanguage).toHaveAttribute("aria-pressed", "true");
    await addDialog.getByLabel("Add a skill").fill("Poise");
    await addDialog.getByLabel("Add a skill").press("Enter");
    await expect(addDialog.getByRole("list", { name: "Chosen skills" })).toContainText("Poise");
    await expect(addDialog).toBeVisible(); // Enter added a chip, it did not save the lesson
    await submitAdd.click();
    await expect(addDialog).toBeHidden();
    await expect(addButton).toBeFocused();
    await expect(cards).toHaveCount(before + 1);

    // A second lesson with no suggestions: skills typed with Enter and a comma.
    await addButton.click();
    await addDialog.getByLabel("Title").fill(`${stamp} two`);
    await addDialog.getByLabel("Description").fill("A description that is long enough to be saved.");
    await addDialog.getByLabel("Add a skill").fill("Testing");
    await addDialog.getByLabel("Add a skill").press("Enter");
    await addDialog.getByLabel("Add a skill").fill("End to end,");

    // Files: an HTML file is refused with the reason; the allowed ones are listed and uploaded after the lesson is saved.
    const attach = addDialog.getByLabel("Attach files", { exact: true });
    await attach.setInputFiles({ name: "page.html", mimeType: "text/html", buffer: Buffer.from("<b>x</b>") });
    await expect(addDialog.getByText("page.html: this type is not allowed.")).toBeVisible();
    await attach.setInputFiles([
      { name: "notes.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4 test") },
      {
        name: "slides.pptx",
        mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
        buffer: Buffer.from("pptx test"),
      },
    ]);
    await expect(addDialog.getByRole("list", { name: "Files to upload" })).toContainText("notes.pdf");
    await expect(addDialog.getByRole("list", { name: "Files to upload" })).toContainText("slides.pptx");

    // The first three PUTs of slides.pptx are dropped (all of one upload's attempts): that file fails, the rest is fine.
    let dropped = 0;
    await page.route("**/api/dev/fake-resource/**", async (route) => {
      if (route.request().method() === "PUT" && route.request().url().includes("slides") && dropped < 3) {
        dropped++;
        return route.abort();
      }
      return route.continue();
    });
    await submitAdd.click();
    const progress = page.getByTestId("resource-upload-progress");
    await expect(progress.getByText("did not go through")).toBeVisible({ timeout: 20_000 });
    await expect(progress).toContainText("The lesson is saved");
    await expect(progress.getByText("Uploaded")).toHaveCount(1); // notes.pdf got through
    await progress.getByRole("button", { name: "Retry" }).click();
    await expect(addDialog).toBeHidden({ timeout: 20_000 }); // everything is up: the dialog closes by itself
    await expect(cards).toHaveCount(before + 2);

    // The two new lessons are the last two cards. Address them by position: a card's text changes while it is edited.
    const first = cards.nth(before);
    const second = cards.nth(before + 1);
    await expect(first.getByTestId("admin-lesson-title")).toHaveText(`${stamp} one`);
    await expect(first.getByTestId("admin-lesson-published")).toHaveText("Draft");
    await expect(first.getByTestId("admin-lesson-video")).toHaveText("No video");
    await expect(first.getByRole("list", { name: "Skills" })).toContainText("Body language");
    await expect(first.getByRole("list", { name: "Skills" })).toContainText("Poise");
    await expect(first.getByRole("list", { name: "Skills" })).not.toContainText("Interview skills");
    await expect(first.getByTestId("admin-lesson-needs-content")).toHaveCount(0);
    await expect(second.getByRole("list", { name: "Skills" })).toContainText("End to end");

    // The files show on the second card as Ready; rename one, remove the other (with a confirmation).
    const files = second.getByTestId("admin-resource");
    await expect(files).toHaveCount(2);
    await expect(files.first()).toContainText("Ready");
    await second.getByRole("button", { name: /^Rename file/ }).first().click();
    const renameDialog = page.getByRole("dialog", { name: "Rename file" });
    await renameDialog.getByLabel("Name shown to learners").fill("Study notes");
    await renameDialog.getByRole("button", { name: "Save" }).click();
    await expect(renameDialog).toBeHidden();
    await expect(second.getByTestId("admin-resource-title").filter({ hasText: "Study notes" })).toHaveCount(1);
    await second.getByRole("button", { name: /^Remove file slides/ }).click();
    await page.getByRole("dialog", { name: "Remove this file?" }).getByRole("button", { name: "Remove file" }).click();
    await expect(files).toHaveCount(1);

    // Publishing needs a ready video.
    await first.getByTestId("admin-lesson-publish").click();
    await expect(first.getByTestId("admin-lesson-error")).toContainText("Upload a video first");

    // Edit changes the title; the saved skills are ticked and nothing new is added on its own.
    await first.getByRole("button", { name: /^Edit/ }).click();
    const editDialog = page.getByRole("dialog", { name: "Edit lesson" });
    await expect(editDialog.getByRole("list", { name: "Chosen skills" })).toContainText("Poise");
    await editDialog.getByLabel("Title").fill(`${stamp} renamed`);
    await editDialog.getByRole("button", { name: "Save changes" }).click();
    await expect(editDialog).toBeHidden();
    await expect(first.getByTestId("admin-lesson-title")).toHaveText(`${stamp} renamed`);
    await expect(first.getByRole("list", { name: "Skills" })).not.toContainText("Interview skills");

    // Move the second one up: it takes the first one's place.
    await second.getByRole("button", { name: /^Move .* up$/ }).click();
    await expect(cards.nth(before).getByTestId("admin-lesson-title")).toHaveText(`${stamp} two`);
    await expect(cards.nth(before + 1).getByTestId("admin-lesson-title")).toHaveText(`${stamp} renamed`);

    // Video history: a lesson with three uploads. Only a Previous one can be made live (a swap, nothing is lost).
    await seedVideoHistory(`${stamp} two`);
    await page.reload();
    await expect(cards).toHaveCount(before + 2);
    const secondAfter = cards.nth(before); // "two" moved up above "renamed" earlier
    await secondAfter.getByRole("button", { name: "Video history" }).click();
    const versions = secondAfter.getByTestId("video-version");
    await expect(versions).toHaveCount(3);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await expect(versions.nth(0)).toHaveAttribute("data-status", "live");
    await expect(versions.nth(1)).toHaveAttribute("data-status", "previous");
    await expect(versions.nth(1)).toContainText("restorable until");
    await expect(versions.nth(2)).toHaveAttribute("data-status", "expired");
    await expect(versions.nth(2)).toContainText("file removed");
    await expect(secondAfter.getByRole("button", { name: "Make this the live video" })).toHaveCount(1); // not for Live or Expired
    await secondAfter.getByRole("button", { name: "Make this the live video" }).click();
    const swapDialog = page.getByRole("dialog", { name: "Make this the live video?" });
    await expect(swapDialog).toContainText("The current one stays in history for 7 days");
    await swapDialog.getByRole("button", { name: "Make this the live video" }).click();
    await expect(swapDialog).toBeHidden();
    await expect(versions.nth(0)).toHaveAttribute("data-status", "previous"); // the 3rd upload now waits in history...
    await expect(versions.nth(1)).toHaveAttribute("data-status", "live"); // ...and the 2nd is live
    await expect(versions.nth(2)).toHaveAttribute("data-status", "expired");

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
    await expect(cards.filter({ hasText: `${stamp} renamed` })).toHaveCount(0);

    // Trash: the lesson waits there with its erase date. Restore puts it back in the SAME place.
    const trashTab = page.getByRole("tab", { name: /^Trash/ });
    await trashTab.click();
    const trashed = page.getByTestId("trash-lesson").filter({ hasText: `${stamp} renamed` });
    await expect(trashed).toHaveCount(1);
    await expect(trashed).toContainText("Erased on");
    await trashed.getByRole("button", { name: /^Restore/ }).click();
    await expect(trashed).toHaveCount(0);
    await page.getByRole("tab", { name: "Lessons" }).click();
    await expect(cards).toHaveCount(before + 2);
    await expect(cards.nth(before).getByTestId("admin-lesson-title")).toHaveText(`${stamp} two`);
    await expect(cards.nth(before + 1).getByTestId("admin-lesson-title")).toHaveText(`${stamp} renamed`); // same place as before

    // Delete permanently needs the title typed; the button stays off until it matches.
    await cards.nth(before + 1).getByRole("button", { name: /^Remove/ }).click();
    await page.getByRole("dialog", { name: "Remove this lesson?" }).getByRole("button", { name: "Remove lesson" }).click();
    await expect(cards).toHaveCount(before + 1);
    await trashTab.click();
    await trashed.getByRole("button", { name: /^Delete .* permanently$/ }).click();
    const deleteDialog = page.getByRole("dialog", { name: "Delete permanently?" });
    const confirmDelete = deleteDialog.getByRole("button", { name: "Delete permanently" });
    await expect(confirmDelete).toBeDisabled();
    await deleteDialog.getByLabel(/Type .* to confirm/).fill("not the title");
    await expect(confirmDelete).toBeDisabled();
    await deleteDialog.getByLabel(/Type .* to confirm/).fill(`${stamp} renamed`);
    await expect(confirmDelete).toBeEnabled();
    await confirmDelete.click();
    await expect(deleteDialog).toBeHidden();
    await expect(trashed).toHaveCount(0);
  });
});

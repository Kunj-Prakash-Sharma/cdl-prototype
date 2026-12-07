// Video on real courses (docs/specs/video.md), in a real browser against the TEST database with the FAKE video provider
// (playwright.config.ts forces it, so no test ever touches real storage). Covers the catalog (sample courses faded, real
// ones first), the admin Courses pages (add, rename, publish needs a video, reorder) and the learner page for a real
// course with no published lessons. The real upload and playback are hand-tested against the dev bucket.
// Needs network access (Turnstile) for the admin login.
import { expect, test, type Locator, type Page } from "../support/fixtures";
import { enterCode, requestCode } from "../support/chat-e2e";
import { e2eAdminPhone, seedVideoHistory } from "../support/e2e";

/** Nothing may be wider than the screen. (A phone-emulating browser grows its layout to fit wide content, so scrollWidth alone can lie: check every element's right edge against the real screen width.) */
async function expectFitsScreen(page: Page) {
  const width = page.viewportSize()!.width;
  const offenders = await page.evaluate(
    (w) =>
      [...document.querySelectorAll("body *")]
        .filter((e) => e.getBoundingClientRect().right > w + 1 && e.getBoundingClientRect().width > 0)
        .slice(0, 5)
        .map((e) => `${e.tagName}[${e.getAttribute("data-testid") ?? String(e.className).slice(0, 40)}]`),
    width,
  );
  expect(offenders).toEqual([]);
}

test.describe("video: catalog and admin lessons", () => {
  test.describe.configure({ timeout: 120_000 });
  test.use({ actionTimeout: 15_000 });

  test("the catalog fades the sample courses and lists the real ones first", async ({ page }) => {
    await page.goto("/learn");
    const cards = page.locator("article:visible").filter({ has: page.locator("h3") }); // a card is an article (payments merge)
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

  test("an admin adds a lesson, renames it, cannot publish without a video, and reorders @smoke", async ({
    page,
  }, testInfo) => {
    // Index 0 and 1 of each project are used by the auth and callbacks specs; this one takes the next.
    const phone = e2eAdminPhone(testInfo.project.name, testInfo.repeatEachIndex + 2, testInfo.retry);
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
    await expect(pageDialog.getByLabel("Course description")).toHaveValue(
      `A real description of ${courseTitle} for the e2e test.`,
    );
    await expect(pageDialog.getByLabel("What you'll learn")).toHaveValue(
      "Answer questions calmly\nPrepare a short story",
    );
    await expect(pageDialog.getByText(/currently see the placeholder/)).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(pageDialog).toBeHidden();
    await expect(editPage).toBeFocused();

    const stamp = `E2E ${Date.now()}`;
    const cards = page.getByTestId("admin-lesson");
    const before = await cards.count();
    const addButton = page.getByTestId("add-lesson"); // the header button (the rail has its own, "add-lesson-rail")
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
    await expectFitsScreen(page);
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
    await addDialog
      .getByLabel("Description")
      .fill("Practice answering interview questions with confident posture and a calm voice.");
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

    // The two new lessons are the last two rows of the rail. Address them by position: a row's text changes while it is edited.
    // Picking a row shows that lesson on the right (and puts it in the address, so a refresh keeps it).
    const detail = page.getByTestId("admin-lesson-detail");
    const pick = async (row: Locator) => {
      await row.getByTestId("admin-lesson-title").click();
    };
    const first = cards.nth(before);
    const second = cards.nth(before + 1);
    await expect(first.getByTestId("admin-lesson-title")).toHaveText(`${stamp} one`);
    await expect(first.getByTestId("admin-lesson-published")).toHaveText("Draft · no video");
    await expect(first.getByTestId("admin-lesson-needs-content")).toHaveCount(0);
    await pick(first);
    await expect(detail.getByTestId("admin-lesson-heading")).toHaveText(`${stamp} one`);
    await expect(detail.getByTestId("admin-lesson-video")).toHaveText("No video");
    await expect(detail.getByTestId("admin-lesson-state")).toHaveText("Draft");
    const chosen = detail.getByRole("list", { name: "Chosen skills" });
    await expect(chosen).toContainText("Body language");
    await expect(chosen).toContainText("Poise");
    await expect(chosen).not.toContainText("Interview skills");
    await expectFitsScreen(page);

    await pick(second);
    await expect(detail.getByTestId("admin-lesson-heading")).toHaveText(`${stamp} two`);
    await expect(page).toHaveURL(/[?&]lesson=[0-9a-f-]{36}/); // the chosen lesson is in the address
    await expect(detail.getByRole("list", { name: "Chosen skills" })).toContainText("End to end");

    // The files show on the second lesson as Ready; rename one, remove the other (with a confirmation).
    const files = detail.getByTestId("admin-resource");
    await expect(files).toHaveCount(2);
    await expect(files.first()).toContainText("Ready");
    await detail
      .getByRole("button", { name: /^Rename file/ })
      .first()
      .click();
    const renameDialog = page.getByRole("dialog", { name: "Rename file" });
    await renameDialog.getByLabel("Name shown to learners").fill("Study notes");
    await renameDialog.getByRole("button", { name: "Save" }).click();
    await expect(renameDialog).toBeHidden();
    await expect(detail.getByTestId("admin-resource-title").filter({ hasText: "Study notes" })).toHaveCount(1);
    await detail.getByRole("button", { name: /^Remove file slides/ }).click();
    await page.getByRole("dialog", { name: "Remove this file?" }).getByRole("button", { name: "Remove file" }).click();
    await expect(files).toHaveCount(1);

    // "Attach files" adds a file to a lesson that already exists.
    await detail.getByTestId("attach-files").click();
    const attachDialog = page.getByRole("dialog", { name: "Attach files" });
    await attachDialog.getByLabel("Attach files", { exact: true }).setInputFiles({
      name: "extra.pdf",
      mimeType: "application/pdf",
      buffer: Buffer.from("%PDF-1.4 extra"),
    });
    await expect(attachDialog.getByRole("list", { name: "Files to upload" })).toContainText("extra.pdf");
    await attachDialog.getByRole("button", { name: "Upload file" }).click();
    await expect(attachDialog).toBeHidden({ timeout: 20_000 });
    await expect(files).toHaveCount(2);
    await expect(detail.getByTestId("admin-resource-title").filter({ hasText: "extra" })).toHaveCount(1);

    // Publishing needs a ready video.
    await pick(first);
    await detail.getByTestId("admin-lesson-publish").click();
    await expect(detail.getByTestId("admin-lesson-error")).toContainText("Upload a video first");

    // The details are edited right here. Saving with a bad value shows the error next to the field.
    const titleField = detail.getByLabel("Title", { exact: true });
    await titleField.fill("");
    await detail.getByTestId("admin-lesson-save").click();
    await expect(detail.getByText("Enter a title.")).toBeVisible();
    await expect(titleField).toBeFocused();

    // Typing and then clicking another lesson asks "Discard changes?": Cancel keeps the typing, Discard drops it.
    await titleField.fill(`${stamp} renamed`);
    await pick(second);
    const discard = page.getByRole("dialog", { name: "Discard changes?" });
    await expect(discard).toBeVisible();
    // Escape is Cancel. (On a phone-sized dev page the Next.js dev badge sits on top of the left-hand Cancel button.)
    await page.keyboard.press("Escape");
    await expect(discard).toBeHidden();
    await expect(detail.getByTestId("admin-lesson-heading")).toHaveText(`${stamp} one`);
    await expect(titleField).toHaveValue(`${stamp} renamed`);
    await pick(second);
    await page
      .getByRole("dialog", { name: "Discard changes?" })
      .getByRole("button", { name: "Discard changes" })
      .click();
    await expect(detail.getByTestId("admin-lesson-heading")).toHaveText(`${stamp} two`);
    await pick(first);
    await expect(titleField).toHaveValue(`${stamp} one`); // the discarded typing is gone

    // Save keeps it: the rail row and the heading change; the saved skills stay and nothing new is added on its own.
    await titleField.fill(`${stamp} renamed`);
    await detail.getByTestId("admin-lesson-save").click();
    await expect(first.getByTestId("admin-lesson-title")).toHaveText(`${stamp} renamed`);
    await expect(detail.getByTestId("admin-lesson-saved")).toBeVisible();
    await expect(detail.getByRole("list", { name: "Chosen skills" })).not.toContainText("Interview skills");
    await pick(second); // no "Discard changes?": nothing is unsaved now
    await expect(detail.getByTestId("admin-lesson-heading")).toHaveText(`${stamp} two`);

    // Move the second one up with the button: it takes the first one's place.
    await detail.getByRole("button", { name: /^Move .* up$/ }).click();
    await expect(cards.nth(before).getByTestId("admin-lesson-title")).toHaveText(`${stamp} two`);
    await expect(cards.nth(before + 1).getByTestId("admin-lesson-title")).toHaveText(`${stamp} renamed`);

    // Drag and drop with the keyboard: Space lifts the handle, an arrow moves it, Space drops it. It is saved.
    await cards
      .nth(before + 1)
      .getByTestId("lesson-drag-handle")
      .focus();
    // dnd-kit starts and moves asynchronously: give each key a moment, as a person would.
    await page.keyboard.press("Space");
    await page.waitForTimeout(400);
    await page.keyboard.press("ArrowUp");
    await page.waitForTimeout(400);
    await page.keyboard.press("Space");
    await expect(cards.nth(before).getByTestId("admin-lesson-title")).toHaveText(`${stamp} renamed`);
    await expect(cards.nth(before + 1).getByTestId("admin-lesson-title")).toHaveText(`${stamp} two`);
    await page.reload();
    await expect(cards.nth(before).getByTestId("admin-lesson-title")).toHaveText(`${stamp} renamed`);
    await expect(cards.nth(before + 1).getByTestId("admin-lesson-title")).toHaveText(`${stamp} two`);
    // Put them back the way the rest of this test expects ("two" first), with the button this time.
    await pick(cards.nth(before + 1));
    await detail.getByRole("button", { name: /^Move .* up$/ }).click();
    await expect(cards.nth(before).getByTestId("admin-lesson-title")).toHaveText(`${stamp} two`);

    // Previous versions: a lesson with three uploads. Only a Previous one can be made live (a swap, nothing is lost).
    await seedVideoHistory(`${stamp} two`);
    await page.reload();
    await expect(cards).toHaveCount(before + 2);
    await expect(cards.nth(before).getByTestId("admin-lesson-older")).toContainText("Older video · until");
    await pick(cards.nth(before));
    await expect(detail.getByTestId("admin-lesson-heading")).toHaveText(`${stamp} two`);
    await expect(detail.getByTestId("admin-lesson-video")).toHaveText("Video ready");
    await expect(detail.getByTestId("previous-versions")).toContainText("2"); // the previous and the expired one
    await detail.getByTestId("previous-versions").click();
    const versionsDialog = page.getByRole("dialog", { name: "Video versions" });
    const versions = versionsDialog.getByTestId("video-version");
    await expect(versions).toHaveCount(3);
    await expectFitsScreen(page);
    await expect(versions.nth(0)).toHaveAttribute("data-status", "live");
    await expect(versions.nth(1)).toHaveAttribute("data-status", "previous");
    await expect(versions.nth(1)).toContainText("restorable until");
    await expect(versions.nth(2)).toHaveAttribute("data-status", "expired");
    await expect(versions.nth(2)).toContainText("file removed");
    // The live video is previewed at once; a previous one can be previewed; the expired one has no buttons at all.
    await expect(versionsDialog.getByTestId("version-player")).toHaveAttribute("src", /\/sample\/lecture\.mp4/);
    await expect(versions.nth(0)).toContainText("Previewing");
    await versions.nth(1).getByRole("button", { name: "Preview" }).click();
    await expect(versions.nth(1)).toContainText("Previewing");
    await expect(versionsDialog.getByTestId("version-previewing")).toContainText("Only you can see this preview");
    await expect(versions.nth(2).getByRole("button")).toHaveCount(0);
    await expect(versionsDialog.getByRole("button", { name: "Make this the live video" })).toHaveCount(1); // not for Live or Expired
    await versionsDialog.getByRole("button", { name: "Make this the live video" }).click();
    const swapDialog = page.getByRole("dialog", { name: "Make this the live video?" });
    await expect(swapDialog).toContainText("The current one stays in history for 7 days");
    await swapDialog.getByRole("button", { name: "Make this the live video" }).click();
    await expect(swapDialog).toBeHidden();
    await expect(versions.nth(0)).toHaveAttribute("data-status", "previous"); // the 3rd upload now waits in history...
    await expect(versions.nth(1)).toHaveAttribute("data-status", "live"); // ...and the 2nd is live
    await expect(versions.nth(2)).toHaveAttribute("data-status", "expired");
    await versionsDialog.getByRole("button", { name: "Close", exact: true }).last().click();
    await expect(versionsDialog).toBeHidden();

    const trashedBefore = await page.getByTestId("trash-lesson").count(); // other runs may have left lessons there

    // Remove asks first. Escape closes the dialog and focus goes back to the Remove button; Tab stays inside the dialog.
    await pick(cards.nth(before + 1));
    await expect(detail.getByTestId("admin-lesson-heading")).toHaveText(`${stamp} renamed`);
    const removeButton = detail.getByRole("button", { name: /^Remove .*renamed/ });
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

    // Trash: the amber chip and the tab show it; the lesson waits there with its erase date (30 days is not "soon").
    // Restore puts it back in the SAME place.
    const trashChip = page.getByTestId("trash-chip");
    await expect(trashChip).toContainText(
      `Trash: ${trashedBefore + 1} ${trashedBefore === 0 ? "lesson," : "lessons,"}`,
    );
    await trashChip.click();
    await expect(page.getByRole("tab", { name: /^Trash/ })).toHaveAttribute("aria-selected", "true");
    const trashed = page.getByTestId("trash-lesson").filter({ hasText: `${stamp} renamed` });
    await expect(trashed).toHaveCount(1);
    await expect(trashed.getByTestId("trash-erase-pill")).toContainText("Erased in 30 days");
    await expect(trashed).toHaveAttribute("data-soon", "false");
    await expect(trashed).toContainText("0 videos");
    await expect(trashed).toContainText("0 files");
    await trashed.getByRole("button", { name: /^Restore/ }).click();
    await expect(trashed).toHaveCount(0);
    await expect(page.getByTestId("trash-lesson")).toHaveCount(trashedBefore);
    await page.getByRole("tab", { name: "Lessons" }).click();
    await expect(cards).toHaveCount(before + 2);
    await expect(cards.nth(before).getByTestId("admin-lesson-title")).toHaveText(`${stamp} two`);
    await expect(cards.nth(before + 1).getByTestId("admin-lesson-title")).toHaveText(`${stamp} renamed`); // same place as before

    // Delete permanently needs the title typed; the button stays off until it matches.
    await pick(cards.nth(before + 1));
    await detail.getByRole("button", { name: /^Remove .*renamed/ }).click();
    await page
      .getByRole("dialog", { name: "Remove this lesson?" })
      .getByRole("button", { name: "Remove lesson" })
      .click();
    await expect(cards).toHaveCount(before + 1);
    await page.getByRole("tab", { name: /^Trash/ }).click();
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

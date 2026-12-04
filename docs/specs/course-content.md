# Spec: Course content management (admin)

- **Status (2026-12-02): IMPLEMENTED, hand-test of the admin redesign pending (handoff 22b item 12).** Steps 1 to 6 are built and committed, including the custom player controls (`f11044e`). Approved by the owner on 2026-11-30 (decisions below). **Build progress (2026-11-30):** steps 1, 2, 3a, 3b and 3c built and committed; 3d (course page text) built and committed. Server side complete. Step 4 (admin UI) built: modal focus, confirm dialog, Add/Edit lesson dialog with skill chips, resource files with retry, Trash tab, Video history, course page dialog. Not yet in the dialog: the optional video (the lesson card uploads it). Step 5 (learner page: files, tabs, previous/next bar, Up next, removed panel) built 2026-12-01. Step 6 (custom player) built 2026-12-01. Admin course page redesign (workbench, thumbnails, versions dialog, drag, hardening 1, 2, 3, 5, 6) built 2026-12-01, see [admin-redesign.md](admin-redesign.md). Remaining: 7 (wrap-up: the final hand-test pass). Resume point and details: [handoff.md](../handoff.md) section 16.
- **Owner:** Tanu (with Claude)
- **Related decisions:** D95, D96 (video), D97 (this spec), D40 (watermark, no DRM), D66 (free previews), D83 (entitlements)
- **Builds on:** [video.md](video.md) (lessons, videos, admin Courses pages, S3 adapter). Read its "Phase B status" first.

## Goal
An admin can run the content of a real course without a developer: add, edit and delete lessons with a description, skills and optional files (PDF and others), edit the course page text, and see learners get all of it. Today a lesson is only a title and a video, and the course text on the learner page is placeholder text in `courses.ts`.

## Scope

### 1. Lesson details (required for a chapter or lecture)
- A lesson gains a **description** (required) and **skills** (required, 1 to 8).
- Description: plain text, 20 to 1,000 characters, line breaks kept, shown as text (never as HTML).
- Skills: short labels, 2 to 40 characters each, trimmed, duplicates removed case-insensitively, at most 8 per lesson.
- **Publish gate:** a lesson can be published only with a ready video **and** a description **and** at least one skill (error code `incomplete`).
- Lessons that already exist (the 17 uploaded on 2026-11-27) have no description or skills. They stay published; the admin list marks them "Needs description and skills" until the admin fills them in.

### 2. Add / edit lesson as a modal
- "Add lesson" opens a dialog (reuse `components/ui/modal.tsx`: bottom sheet on phones, centred on `sm+`). The same dialog edits a lesson.
- **Fields:** Title (required, 1 to 120), Description (required), Skills (chips, required), Free preview (switch, default off), Resources (optional, multiple files), Video (optional here; it can be added later from the lesson card).
- Saving creates the lesson as a **draft**, then uploads the chosen resources and video one by one with a progress line each. If a file fails, the lesson and the other files stay; the card shows what failed with a retry (partial success, never lose typed text).
- Validation shows next to the field, in plain words. The Save button stays enabled so the errors are discoverable; focus moves to the first error.

### 3. Skill suggestions (no AI)
- While the admin types the title and description, a "Suggested skills" row of chips appears, pre-selected. The admin can untick any, add their own (type + Enter or comma), and remove chips.
- **Vocabulary** = every skill already used on any lesson (all courses) + the course's own `skills` in `courses.ts` + a small starter list kept in code. Typing autocompletes from it, so wording stays consistent ("Interview" vs "Interviews" are not both created).
- **Matching** is a pure function, `suggestSkills({ title, description, vocabulary, chosen })` in `modules/catalog/skills.ts`: lower-case words of title and description, simple plural stripping, a vocabulary entry is suggested when all its words appear. Returns at most 6, excluding chosen ones, best matches first. The vocabulary is passed to the dialog as data, so matching runs in the browser with no extra request.
- AI extraction from the video transcript is a later add-on (needs speech-to-text, an AI service, cost and a privacy review of client content). The chips work the same way, so it can be added without redoing this.

### 4. Resources (optional per lesson)
- **Allowed types:** PDF, Word (docx), Excel (xlsx), PowerPoint (pptx), ZIP, PNG, JPG, plain text. **No** HTML, SVG, JS or executables (stored-XSS and malware risk). Checked by extension and declared content type on both the admin side (browser) and the server.
- **Limits:** 50 MB per file, 10 files per lesson, title 1 to 80 characters (defaults to the file name without its extension).
- **Storage:** the same private bucket, key `resources/<resourceId>/<safe file name>` (file name reduced to letters, digits, space, `.`, `_`, `-`). Upload goes straight from the browser with a presigned PUT (content type and size signed), then a "complete" call checks the object exists and has the declared size (same shape as video).
- **Download:** a learner gets a short-lived (5 minutes) signed link with `Content-Disposition: attachment`, only after the access check: **logged in AND (the lesson is a free preview OR the learner is entitled to the course)**. (Assumption: unlike video previews, resource downloads need a login. Change here if the client wants open downloads.) The link is never stored.
- The admin can rename and delete a resource.

### 5. Remove a lesson = Trash (soft delete), never an instant erase
- **Normal path is Replace:** to fix or swap content the admin edits the lesson or replaces its video (instant, progress kept). Remove is for lessons that should not exist any more.
- **Remove lesson** (any lesson, published or not) opens a confirmation that says what happens: the lesson disappears for learners at once, goes to **Trash** for **30 days**, and can be restored. It sets `lessons.deleted_at`; nothing in the database or the bucket is touched.
- **Trash** is a tab on `/admin/courses/[slug]`. Each entry shows its title, when it was removed and "Erased on <date>", with **Restore** (back to the same place, as it was: published state, video, resources, learners' saved progress all intact) and **Delete permanently** (type-to-confirm). **Delete permanently** removes the rows and queues the file purge; it cannot be undone from the app.
- **Day 30:** a scheduled job, `catalog.purge_lesson` (job key `purge-lesson:<lessonId>:<deletedAtMs>`; it re-checks that `deleted_at` still equals that time, so a Restore, or a Restore followed by a second Remove, makes the old job a no-op), erases the lesson rows (videos, resources and progress cascade) and queues `catalog.purge_files` for every storage key. **S3 is not involved for the 30 days.** After the files are erased, bucket versioning keeps a hidden copy for 7 more days (a developer can rescue it from the console; the admin screens do not show it).
- **Learners see the removal at once.** Removed lessons are excluded from every list, count and progress percentage (completion = completed lessons / visible lessons). Positions are **not renumbered** (so Restore returns a lesson to the same place); the lists show sequential numbers by order, not by stored position, and up/down moves act on visible lessons only.
- **A learner mid-watch:** the video link they already hold plays until it expires (2 hours). Their next playback request for that lesson returns `not_found`, and the player shows a friendly panel "This lesson was removed" with a **Next lesson** button (no error text, no stack of retries). The previous/next bar stays.
- **Delete resource:** removes it for learners at once and queues its file for the delayed purge (7 days, like old videos), so a mistake can be undone by a developer only; there is no Trash for single resources in v1.
- Courses cannot be created or deleted from the admin in this feature (see out of scope).

### 5b. Video history and "make this the live video"
- Each lesson card gets a **Video history** list: every upload of that lesson, newest first, with upload date, length, size and a label:
  - **Live now** (the lesson's current video; it never expires),
  - **Previous · restorable until <date>** (replaced, file still stored),
  - **Expired · file removed** (replaced and already purged).
- **Make this the live video** on a Previous entry is a **swap**, in one transaction: that video becomes current and the one that was live becomes Previous with `replaced_at = now` and a fresh restorable window. Nothing is lost; the admin can swap back. The confirmation says: "Learners will see this video from now on. The current one stays in history for 7 days." The button says "Make this the live video" (not "Restore", which is confusing next to Trash).
- **Learners during a swap:** same as a replace. Anyone mid-watch finishes on their current link (up to 2 hours); the next playback uses the new live video; saved positions are kept and clamped to the new length.
- **Restorable window = 7 days** (was 24 hours, `PURGE_DELAY_SEC` in `catalog/limits.ts`; change it to 604,800 and update `video.md`). The delayed purge still never deletes the live video. **No job is ever cancelled.** Each purge job carries the `replaced_at` time of the replacement that scheduled it (job key `purge:<videoId>:<replacedAtMs>`) and, when it runs, checks that the video is still previous **and** that its `replaced_at` still equals that time. A swap back to this video, or a later replace (a new `replaced_at`), makes the old job a no-op, and the new episode queues its own job with its own key. So a restored-then-replaced file is never deleted early, never skipped and never left behind.
- After the purge the file is gone from the app; `videos.purged_at` is set so the row shows "Expired". S3 versioning keeps a hidden copy 7 more days (developer rescue only).
- Cost note: 7 instead of 1 day of storage for a 150 MB replaced file is about 0.1 US cent (S3 is roughly 2.5 US cents per GB per month; check the AWS calculator).

### 6. Course page text
- A "Course page" dialog on `/admin/courses/[slug]` edits the **course description** (required, 20 to 2,000 characters) and the **"What you'll learn" list** (1 to 8 lines, each 3 to 120 characters). Stored in a new `course_content` table; the learner page falls back to the text in `courses.ts` while a course has no row.
- **"Skills you'll build"** is not typed: it is the de-duplicated union of the skills of the course's **published** lessons, in first-seen order, at most 12.

### 7. Learner side
- Under the player: the lesson **description**, its **skills** as chips, and its **resources** (download buttons; a lock and "Unlocks with the full course" for a visitor without access).
- The "Resources" tab lists all resources of the course grouped by lesson. The Overview tab shows the course description, "What you'll learn" and the computed skills.
- Nothing from `courses.ts` placeholders shows for a real course once its row exists. Lessons without a description show no empty box.
- **Previous / Next bar:** a slim bar directly **under** the player, always visible: "← Previous: <title>" on the left, "Next: <title> →" on the right, titles shortened with an ellipsis, each at least 44px tall, thumb-reachable on a phone. A disabled side is shown dimmed (first and last lesson). Next shows a lock icon when the next lesson is not available to this learner.
- **End of a lesson (inside the player):** an "Up next" card with the next title, a **Play now** button, a **Cancel** button and a 5-second countdown; when it reaches 0 the next lesson starts by itself. Cancel (or any click or key press in the card) stops the countdown and leaves **Next lesson** and **Replay**. No auto-advance when the next lesson is locked (the card explains and offers Unlock or Replay) or when the browser blocks autoplay (the next lesson opens paused with a play button). On the last lesson the card says "Course complete" with **Replay**. `prefers-reduced-motion`: the countdown shows as text only, no animation.
- **Removed lesson:** the player area shows "This lesson was removed" with **Next lesson** (see section 5).
- **Custom player controls (replace the native controls bar):** play/pause, back 10 s and forward 10 s, seek bar (keyboard: arrows move 5 s), elapsed / total time, volume and mute, speed (1x, 1.25x, 1.5x, 2x), and **fullscreen of the whole stage** (so the watermark, the end card and the removed panel stay visible in fullscreen; this closes the "native fullscreen hides the watermark" gap). Shortcuts while the player has focus: Space or K play/pause, M mute, F fullscreen, Left/Right seek. Controls hide a few seconds after the pointer or touch goes idle while playing and return on any movement; all buttons have text labels for assistive tech and are at least 44px; no download button; V5 navy stage and gold accents as in the sample player. If this chunk runs late, the build ships first on native controls and the custom bar follows as its own step (the previous/next bar and end card do not depend on it, except the fullscreen watermark fix).

## Out of scope
- Creating or deleting **courses** from the admin (a new course still needs an entry in `courses.ts`; this moves to the database with E7). Price, category, level and instructor stay in `courses.ts`.
- Rich text or Markdown (plain text only), reordering resources, resource versions, previewing PDFs in the page.
- AI or transcript-based suggestions; bulk import of lessons.
- Editing sample courses (they keep demo content).
- Payments (unchanged: "Payments coming soon").
- A sweep for abandoned `uploading` rows (still a follow-up from the video spec).

## Files and interfaces

### Schema changes (one migration)
- `lessons`: add `description text not null default ''`, `skills text[] not null default '{}'`, `deleted_at timestamptz null` (null = visible; set = in Trash). (Not PII.)
- New `lesson_resources`: `id uuid pk`, `lesson_id uuid fk -> lessons on delete cascade`, `title text`, `file_name text`, `content_type text`, `declared_size_bytes bigint`, `size_bytes bigint null`, `storage_key text`, `state` enum `uploading | ready | failed`, `position int`, `created_at`, `ready_at null`. Index on `(lesson_id, position)`.
- New `course_content`: `course_slug text pk` (checked against `courses.ts` in the service, like `lessons.course_slug`), `description text`, `outcomes text[]`, `updated_at`.
- `videos`: add `purged_at timestamptz null` (set when the delayed purge removed the file; the history shows "Expired"). `replaced_at` already exists. No change to `lesson_progress` (cascade covers a permanently deleted lesson).
- Indexes: lesson lists filter `deleted_at is null`; add `(course_slug, deleted_at, position)`.

### Integrations
- `storage` (built in step 2): interface `uploadUrl({ key, contentType, sizeBytes, expiresInSec })`, `downloadUrl({ key, fileName, contentType?, expiresInSec })` (attachment disposition, safe against header injection), `head(key) -> { sizeBytes } | null`, `remove(key)`; adapters `storage/s3.ts` and `storage/fake.ts`; shared `integrations/aws.ts` holds `createS3Client` and `isS3NotFound` for both S3 adapters. The content type must be signed explicitly (`signableHeaders`): without it only the size is signed. `STORAGE_PROVIDER=s3` uses `VIDEO_BUCKET`... **decision:** the same bucket by default; env `STORAGE_PROVIDER=s3` plus an optional `STORAGE_BUCKET` (falls back to `VIDEO_BUCKET`); a separate bucket later if the client wants. Fake adapter gets the same methods (in-memory sizes, like the fake video adapter) and a dev route `api/dev/fake-resource/[...key]`.
- Delayed jobs use the existing `queue.enqueue` (no cancel needed: each job re-checks the timestamp it was scheduled for, see section 5b): `catalog.purge_files` (payload: provider and storage keys; the existing video purge looks a video up by id, which no longer exists after a lesson is erased), `catalog.purge_lesson` (day-30 erase of a Trashed lesson; idempotent; skipped if the lesson was restored). Both run in the worker, so the worker must run for any purge to happen.

### Module `src/modules/catalog/`
- `skills.ts` (pure): `normalizeSkills(list)`, `suggestSkills(...)`.
- `resources.ts` (pure): `validateResourceFile({ fileName, contentType, sizeBytes })`, `safeFileName(name)`.
- `lessons.ts` (changed): `createLesson` and `updateLesson` take `description` and `skills`; new `removeLesson` (to Trash), `restoreLesson`, `deleteLessonForever`, `listTrash`; every list and count filters `deleted_at is null`; `setPublished` adds the `incomplete` check; new `listVideoHistory(lessonId)` and `makeVideoLive(videoId)` (the swap, cancels the pending purge of the video that becomes live).
- `resources-service.ts`: `startResourceUpload`, `completeResourceUpload`, `renameResource`, `deleteResource`, `listResourcesForCourse`, `getResourceDownload` (access check + rate limit + link).
- `course-content.ts`: `getCourseContent(slug)` (row or `courses.ts` fallback, plus computed skills), `setCourseContent`.
- `service.ts` exports the new functions (other modules and pages import only this). New error codes: `incomplete`, `too_many_resources`, `file_type_not_allowed`, `file_too_large`.
- `LessonView` gains `description`, `skills`, `resourceCount`, `needsContent` (true when description or skills are missing).

### Routes and actions (`catalog/actions.ts`)
Admin (each starts with `requireAdmin()`): `createLessonAction` and `updateLessonAction` (extended), `removeLessonAction`, `restoreLessonAction`, `deleteLessonForeverAction`, `makeVideoLiveAction`, `startResourceUploadAction`, `completeResourceUploadAction`, `renameResourceAction`, `deleteResourceAction`, `setCourseContentAction`. Learner: `getResourceDownloadAction` (session optional; refuses anonymous with `login_required`). No new REST routes except the dev-only fake upload route.

### UI (tokens only, check at 375px)
- `components/admin/lesson-dialog.tsx` (Add and Edit), `skill-chips.tsx` (chips input with suggestions and autocomplete), `resource-picker.tsx`, `confirm-dialog.tsx` (remove, delete permanently, make live), `trash-view.tsx`, `video-history.tsx`, `course-text-dialog.tsx`; `lesson-controls.tsx` cards show description summary, skills, resources count, "Needs description and skills" badge, Edit and Delete buttons.
- Learner: `real-course-experience.tsx` gets the description, skills and resources under the player, Overview and Resources tabs (V5 course page layout, same tab style as the sample course page), and the previous/next bar; `real-player.tsx` gets the end-of-lesson card with the 5-second auto-advance, the removed panel, and (later step) the custom control bar in a new `player-controls.tsx`.
- `ui/modal.tsx` gains focus handling: focus moves into the dialog on open, is trapped while open, and returns to the button that opened it.

## Rules and invariants that apply
- Every admin action calls `requireAdmin()` first; every input is zod-validated at the boundary; error responses are fixed codes (`ActionResult`), never stack traces or S3 messages.
- Learner downloads: signed and expiring, checked against the login and entitlement (the video invariant applies to files too). Rate limit per user (60 an hour) and per IP.
- No personal data in logs or events. New event `resource_downloaded { courseId, lessonId }` (no user id in the properties; the existing analytics rule applies). Log lines carry ids only, never file names typed by users beyond what is needed.
- Text from the admin (description, skills, titles, outcomes) is always rendered as text, never as HTML (`dangerouslySetInnerHTML` is forbidden).
- Modules talk only through `service.ts`; pages import the catalog service, never its repo.
- Tests never touch real storage: `VIDEO_PROVIDER` and `STORAGE_PROVIDER` are forced to `fake` in the test setup and the Playwright config.

## Edge cases
- A learner whose course access is revoked mid-session: the next download or playback is refused (`not_entitled`); links already issued live until they expire (5 minutes for files).
- Two admins edit the same lesson: last save wins (no locking in v1); the lesson list reloads after every save.
- Duplicate skill spellings ("Resume Writing" vs "resume writing"): merged by the case-insensitive rule; the first spelling wins.
- A file with a wrong extension but allowed content type (or the reverse) is refused. A zero-byte file, or a size different from the declared one after upload, marks the resource `failed`.
- The browser tab closes mid-upload: the lesson exists as a draft; the resource row stays `uploading` and is not shown to learners (cleanup is the same follow-up sweep as videos).
- Remove during a learner's playback: handled in section 5 (link plays until it expires, then the friendly removed panel).
- Restore a Trashed lesson whose files were already erased cannot happen: erasing happens only at day 30 or by Delete permanently, both of which remove the lesson row too.
- Two admins: one restores a lesson while the day-30 job runs: the job re-checks `deleted_at` inside its transaction and does nothing if the lesson is back.
- Making a Previous video live whose file was already purged is refused (`file_removed`); the button is not shown for Expired entries.
- Auto-advance never skips a lesson the learner cannot open, never loops, and stops if the tab is hidden for the whole countdown (it waits until the tab is visible again).
- Positions are never renumbered on Remove (so Restore returns a lesson to the same place); displayed numbers are computed from the order of visible lessons.
- An empty course (no published lesson) keeps showing "Lessons for this course are coming soon."
- Very long skill lists or descriptions: refused by the limits above with a clear message, never truncated silently.
- A visitor with no access sees resource names but no links.

## Verification (end to end)
**Unit (pure, no database)**
- `normalizeSkills`: trims, drops empties, merges case-insensitive duplicates, caps at 8, rejects over-long labels.
- `suggestSkills`: finds vocabulary entries from the title and description, handles plurals, excludes chosen ones, caps at 6, returns nothing for unrelated text.
- `validateResourceFile` and `safeFileName`: allowed and refused types (html, svg, exe), size limit, path tricks (`../`, slashes, control characters, very long names).
- Env and adapter: `storage/s3.ts` presigned PUT carries signed content type and length and no checksum parameters; download link carries the attachment disposition; `head` maps 404 to `null` (stubbed client, like `video/s3.test.ts`).

**Integration (`self_test` database, fake storage)**
- `createLesson` refuses a missing description or empty skills; `updateLesson` re-validates; `setPublished` returns `incomplete` without them.
- Resource flow: start, complete (size match), size mismatch marks `failed`, limit of 10, rename, delete queues one purge.
- `removeLesson` hides a published lesson from `listLessons`, counts and progress percentages and keeps every row; `restoreLesson` brings it back to the same position and cancels the day-30 job; `deleteLessonForever` erases rows and queues one `purge_files` with every key; the day-30 job erases a Trashed lesson, skips a restored one, and is safe to repeat; playback of a removed lesson returns `not_found`.
- Video history: lists versions newest first with the right labels; `makeVideoLive` swaps current and previous in one transaction, resets the previous one's window, cancels the pending purge of the video that becomes live, refuses an expired one, and keeps progress clamped; the live video is never purged; `PURGE_DELAY_SEC` is 7 days.
- `getResourceDownload`: anonymous refused (`login_required`), logged-in non-entitled refused for a paid lesson and allowed for a preview lesson, entitled allowed; rate limit returns `rate_limited`; the link is not stored.
- `getCourseContent`: fallback to `courses.ts` without a row; computed skills only from published lessons, de-duplicated, in first-seen order.
- Every admin action refuses a non-admin session.

**Playwright (desktop and 375px, fake providers)**
- Add-lesson dialog: empty submit shows errors and moves focus; typing a title and description shows suggested skills pre-selected; removing one, adding one, saving creates a draft with those skills; Escape closes; focus returns to the Add button.
- Edit changes the description; Remove asks for confirmation, the lesson moves to Trash and disappears from the learner page; Restore brings it back; Delete permanently asks to type the title; Video history shows Live now and Previous with a date, and "Make this the live video" swaps them; the page has no horizontal scroll at 375px.
- Learner page: the previous/next bar shows titles and disables at the ends; at the end of a lesson the Up next card counts down 5 seconds and starts the next lesson, Cancel stops it; a removed lesson shows the friendly panel with Next lesson; fullscreen keeps the watermark visible (custom controls).
- Learner page of a real course shows description, skills and a locked or downloadable resource according to the session.

**Hand-test against the real dev bucket (the user)**
- Upload a PDF and a ZIP in the modal; download as admin; open in a private window and confirm the link needs a login; wait for expiry and confirm a 403; try an `.html` file and confirm it is refused.
- Delete a draft lesson with a video and a resource; confirm objects are still in the bucket (versions) until the purge runs (`npm run worker`).

**Commands:** `npm run db:generate && npm run db:migrate && npm run lint && npm run typecheck && npm test && npm run test:int && npx playwright test tests/e2e/video-admin.spec.ts` (then the full Playwright suite before merge). After any merge or pull, run `npm run db:migrate`.

## Build order (about 7 to 8 hours; do the server and admin first, the learner player last)
1. Migration (lessons, `lesson_resources`, `course_content`, `videos.purged_at`), pure functions (skills, resources) and their tests. 2. Storage adapter (S3 and fake) and tests; `queue.cancel`. 3. Services, actions and integration tests (details, resources, Trash and restore, day-30 job, video history and swap, purge delay 7 days). 4. Admin: lesson dialog with skill chips and suggestions, resources, confirm dialogs, Trash tab, video history, course text dialog. 5. Learner: description, skills, resources, tabs, previous/next bar, end-of-lesson card with auto-advance, removed panel. 6. Custom player controls with stage fullscreen (ships last; native controls stay until then). 7. Playwright, docs, handoff, hand-test list.

## Decisions confirmed by the owner (2026-11-30)
1. Resource downloads for free-preview lessons **need a login**.
2. The allowed file types and the 50 MB limit are enough for now.
3. Lessons can be removed even when learners have progress, but nobody is left stranded: **Replace is the normal path (instant)**; Remove goes to **Trash for 30 days** and learners see a friendly message with the next lesson.
4. Replaced videos stay restorable for **7 days** through **Video history** ("Make this the live video" is a swap that loses nothing).
5. Previous/Next sit in a bar under the player; the end of a lesson shows an "Up next" card that **auto-advances after 5 seconds with a Cancel button**.

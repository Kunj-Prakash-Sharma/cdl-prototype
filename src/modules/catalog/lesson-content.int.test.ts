// Integration test: lesson details (description, skills), the publish gate, and Trash (docs/specs/course-content.md).
// Real catalog + commerce + auth watermark on real Postgres; the queue and analytics are stubbed, storage and video are the fakes.
// Run with: npm run test:int
import { eq, sql } from "drizzle-orm";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { enqueue, track } = vi.hoisted(() => ({ enqueue: vi.fn(async () => {}), track: vi.fn() }));
vi.mock("@/integrations/queue", () => ({ queue: { enqueue } }));
vi.mock("@/integrations/analytics", () => ({ analytics: { track } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({}) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/modules/auth/auth", () => ({ auth: {} }));

import { storage } from "@/integrations/storage";
import { video } from "@/integrations/video";
import { db } from "@/lib/db";
import { grantAccess } from "@/modules/commerce/service";
import { COURSES } from "./courses";
import { FILES_PURGE_JOB, LESSON_PURGE_JOB, purgeFiles, purgeLesson } from "./jobs";
import { TRASH_RETENTION_SEC } from "./limits";
import { lessonProgress, lessons, videos } from "./schema";
import {
  completeVideoUpload,
  createLesson,
  deleteLessonForever,
  getPlayback,
  getSkillVocabulary,
  listLessons,
  listProgress,
  listTrash,
  moveLesson,
  removeLesson,
  restoreLesson,
  saveProgress,
  setPublished,
  startVideoUpload,
  updateLesson,
} from "./service";

const COURSE = COURSES[2]!.slug; // its own course, emptied below, so positions are predictable
const stamp = Date.now();
let counter = 0;
const DETAILS = { description: "A short lesson used by the tests.", skills: ["Testing"] };

async function makeUser() {
  const id = `content-test-${stamp}-${counter++}`;
  await db.execute(sql`insert into auth_user (id, name, email) values (${id}, 'Asha', ${id + "@phone.invalid"})`);
  return id;
}
async function makeLesson(title = `Lesson ${stamp}-${counter++}`, extra: object = {}) {
  const res = await createLesson({ courseSlug: COURSE, title, ...DETAILS, ...extra });
  if (!res.ok) throw new Error(`createLesson failed: ${res.code}`);
  return res.lessonId;
}
async function upload(lessonId: string) {
  const start = await startVideoUpload({ lessonId, sizeBytes: 1_000_000 });
  if (!start.ok) throw new Error("start failed");
  const done = await completeVideoUpload({ videoId: start.videoId, durationSec: 600 });
  if (!done.ok) throw new Error(`complete failed: ${done.code}`);
  return start.videoId;
}
const visible = async (includeDraft = true) => (await listLessons(COURSE, { includeDraft })).map((l) => l.id);
const row = async (id: string) => (await db.select().from(lessons).where(eq(lessons.id, id)))[0];
let ip = "";

beforeAll(async () => {
  await db.delete(lessons).where(eq(lessons.courseSlug, COURSE));
});
beforeEach(() => {
  enqueue.mockClear();
  track.mockClear();
  ip = `198.51.100.${counter++ % 250}-${stamp}`;
});

describe("lesson details are required", () => {
  it("createLesson refuses a missing or short description and missing, empty or too many skills", async () => {
    const base = { courseSlug: COURSE, title: "T" };
    const bad = { ok: false, code: "invalid_input" };
    expect(await createLesson({ ...base, skills: ["A skill"] })).toEqual(bad);
    expect(await createLesson({ ...base, description: "too short", skills: ["A skill"] })).toEqual(bad);
    expect(await createLesson({ ...base, description: "x".repeat(1001), skills: ["A skill"] })).toEqual(bad);
    expect(await createLesson({ ...base, description: DETAILS.description })).toEqual(bad);
    expect(await createLesson({ ...base, description: DETAILS.description, skills: [] })).toEqual(bad);
    expect(await createLesson({ ...base, description: DETAILS.description, skills: ["  ", ""] })).toEqual(bad);
    const nine = Array.from({ length: 9 }, (_, i) => `Skill ${i}`);
    expect(await createLesson({ ...base, description: DETAILS.description, skills: nine })).toEqual(bad);
    expect(await createLesson({ ...base, description: DETAILS.description, skills: ["x".repeat(41)] })).toEqual(bad);
  });

  it("stores clean details: trimmed text, skills deduplicated without regard to capitalisation, preview flag", async () => {
    const res = await createLesson({
      courseSlug: COURSE,
      title: `  Cleaned ${stamp}  `,
      description: `  ${DETAILS.description}  `,
      skills: ["Resume Writing", "  resume   writing ", "Interviews"],
      isPreview: true,
    });
    if (!res.ok) throw new Error();
    const view = (await listLessons(COURSE, { includeDraft: true })).find((l) => l.id === res.lessonId)!;
    expect(view).toMatchObject({
      title: `Cleaned ${stamp}`,
      description: DETAILS.description,
      skills: ["Resume Writing", "Interviews"],
      isPreview: true,
      published: false,
      needsContent: false,
    });
  });

  it("updateLesson changes the details with the same rules and needs at least one field", async () => {
    const id = await makeLesson();
    expect(
      await updateLesson({
        lessonId: id,
        description: "Now a better description of the lesson.",
        skills: ["Alpha", "Beta"],
      }),
    ).toEqual({ ok: true });
    expect((await listLessons(COURSE, { includeDraft: true })).find((l) => l.id === id)).toMatchObject({
      description: "Now a better description of the lesson.",
      skills: ["Alpha", "Beta"],
    });
    const bad = { ok: false, code: "invalid_input" };
    expect(await updateLesson({ lessonId: id })).toEqual(bad);
    expect(await updateLesson({ lessonId: id, description: "short" })).toEqual(bad);
    expect(await updateLesson({ lessonId: id, skills: [] })).toEqual(bad);
    expect(await updateLesson({ lessonId: id, skills: ["A", "B"] })).toEqual(bad); // one letter is too short
    expect(await updateLesson({ lessonId: crypto.randomUUID(), title: "x" })).toEqual({ ok: false, code: "not_found" });
  });

  it("a lesson made before the rule is flagged needsContent and cannot be published until it has both", async () => {
    const id = await makeLesson();
    await upload(id);
    await db.update(lessons).set({ description: "", skills: [] }).where(eq(lessons.id, id)); // how the older lessons look
    expect((await listLessons(COURSE, { includeDraft: true })).find((l) => l.id === id)).toMatchObject({
      needsContent: true,
    });
    expect(await setPublished({ lessonId: id, published: true })).toEqual({ ok: false, code: "incomplete" });
    await updateLesson({ lessonId: id, description: DETAILS.description });
    expect(await setPublished({ lessonId: id, published: true })).toEqual({ ok: false, code: "incomplete" }); // still no skill
    await updateLesson({ lessonId: id, skills: ["Testing"] });
    expect(await setPublished({ lessonId: id, published: true })).toEqual({ ok: true });
  });

  it("publishing still reports a missing video first", async () => {
    const id = await makeLesson();
    expect(await setPublished({ lessonId: id, published: true })).toEqual({ ok: false, code: "no_video" });
  });
});

describe("Trash", () => {
  it("removeLesson hides the lesson at once, keeps every row, and queues the day-30 erase tied to the removal time", async () => {
    const id = await makeLesson();
    await upload(id);
    await setPublished({ lessonId: id, published: true });
    const res = await removeLesson({ lessonId: id });
    expect(res).toMatchObject({ ok: true, eraseOn: expect.any(String) });

    expect(await visible(true)).not.toContain(id);
    expect(await visible(false)).not.toContain(id);
    const kept = await row(id);
    expect(kept?.deletedAt).toBeInstanceOf(Date);
    expect(kept?.publishedAt).not.toBeNull(); // restored exactly as it was
    expect(await db.select().from(videos).where(eq(videos.lessonId, id))).toHaveLength(1);

    const trashed = (await listTrash(COURSE)).find((t) => t.id === id)!;
    expect(trashed.deletedAt).toBe(kept!.deletedAt!.toISOString());
    expect(new Date(trashed.eraseOn).getTime() - new Date(trashed.deletedAt).getTime()).toBe(
      TRASH_RETENTION_SEC * 1000,
    );
    expect(res.ok && res.eraseOn).toBe(trashed.eraseOn);

    const ms = kept!.deletedAt!.getTime();
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledWith(
      LESSON_PURGE_JOB,
      { lessonId: id, deletedAtMs: ms },
      { delaySec: TRASH_RETENTION_SEC, singletonKey: `purge-lesson:${id}:${ms}` },
    );
  });

  it("removing twice, or an unknown lesson, is not_found; a failed queue does not undo the removal", async () => {
    const id = await makeLesson();
    expect((await removeLesson({ lessonId: id })).ok).toBe(true);
    expect(await removeLesson({ lessonId: id })).toEqual({ ok: false, code: "not_found" });
    expect(await removeLesson({ lessonId: crypto.randomUUID() })).toEqual({ ok: false, code: "not_found" });
    expect(await removeLesson({ lessonId: "nope" })).toEqual({ ok: false, code: "invalid_input" });

    const other = await makeLesson();
    enqueue.mockRejectedValueOnce(new Error("queue down"));
    expect((await removeLesson({ lessonId: other })).ok).toBe(true);
    expect(await visible()).not.toContain(other);
  });

  it("restoreLesson brings it back exactly as it was, and only works on a lesson in Trash", async () => {
    const id = await makeLesson();
    await upload(id);
    await setPublished({ lessonId: id, published: true });
    const position = (await row(id))!.position;
    await removeLesson({ lessonId: id });
    expect(await restoreLesson({ lessonId: id })).toEqual({ ok: true });
    const view = (await listLessons(COURSE, { includeDraft: false })).find((l) => l.id === id)!;
    expect(view).toMatchObject({ published: true, videoState: "ready", position });
    expect((await listTrash(COURSE)).map((t) => t.id)).not.toContain(id);
    expect(await restoreLesson({ lessonId: id })).toEqual({ ok: false, code: "not_found" }); // not in Trash any more
  });

  it("never reuses or renumbers positions: a new lesson goes after the Trash, a restore returns to its place", async () => {
    const a = await makeLesson();
    const b = await makeLesson();
    const c = await makeLesson();
    const pos = async (id: string) => (await row(id))!.position;
    const [pa, pb, pc] = [await pos(a), await pos(b), await pos(c)];
    await removeLesson({ lessonId: b });
    expect(await pos(a)).toBe(pa);
    expect(await pos(c)).toBe(pc); // no renumbering
    const d = await makeLesson();
    expect(await pos(d)).toBeGreaterThan(pc); // never takes the position the Trash holds
    await restoreLesson({ lessonId: b });
    expect(await pos(b)).toBe(pb);
    const all = await db.select({ p: lessons.position }).from(lessons).where(eq(lessons.courseSlug, COURSE));
    expect(new Set(all.map((r) => r.p)).size).toBe(all.length); // no two lessons share a position
    const order = await visible();
    expect(order.indexOf(a)).toBeLessThan(order.indexOf(b));
    expect(order.indexOf(b)).toBeLessThan(order.indexOf(c));
    expect(order.indexOf(c)).toBeLessThan(order.indexOf(d));
  });

  it("moving lessons swaps only the visible neighbours and leaves the Trash's position alone", async () => {
    const a = await makeLesson();
    const b = await makeLesson();
    const c = await makeLesson();
    const [pa, pb, pc] = [(await row(a))!.position, (await row(b))!.position, (await row(c))!.position];
    await removeLesson({ lessonId: b });
    expect(await moveLesson({ lessonId: c, direction: "up" })).toEqual({ ok: true }); // swaps with a, skipping the Trash
    expect((await row(c))!.position).toBe(pa);
    expect((await row(a))!.position).toBe(pc);
    expect((await row(b))!.position).toBe(pb); // untouched
    const order = await visible();
    expect(order.indexOf(c)).toBeLessThan(order.indexOf(a));
    // `a` is now the last visible lesson: moving it down goes past the end and changes nothing.
    expect(await moveLesson({ lessonId: a, direction: "down" })).toEqual({ ok: true });
    expect((await row(a))!.position).toBe(pc);
    expect((await row(c))!.position).toBe(pa);
    expect(await moveLesson({ lessonId: b, direction: "down" })).toEqual({ ok: false, code: "not_found" }); // cannot move a trashed lesson
  });

  it("a lesson in Trash cannot be edited, published, unpublished or played", async () => {
    const id = await makeLesson(undefined, { isPreview: true });
    await upload(id);
    await setPublished({ lessonId: id, published: true });
    await removeLesson({ lessonId: id });
    expect(await updateLesson({ lessonId: id, title: "x" })).toEqual({ ok: false, code: "not_found" });
    expect(await setPublished({ lessonId: id, published: true })).toEqual({ ok: false, code: "not_found" });
    expect(await setPublished({ lessonId: id, published: false })).toEqual({ ok: false, code: "not_found" });
    expect(await getPlayback({ lessonId: id, userId: null, ip })).toEqual({ ok: false, code: "not_found" }); // even a free preview
  });

  it("a learner who was mid-watch gets not_found, their progress is not listed, and it returns when restored", async () => {
    const user = await makeUser();
    await grantAccess({ userId: user, courseSlug: COURSE, grantedBy: user });
    const id = await makeLesson();
    await upload(id);
    await setPublished({ lessonId: id, published: true });
    expect(await saveProgress({ userId: user, lessonId: id, positionSec: 120 })).toEqual({ ok: true });

    await removeLesson({ lessonId: id });
    expect(await getPlayback({ lessonId: id, userId: user, ip })).toEqual({ ok: false, code: "not_found" });
    expect(await saveProgress({ userId: user, lessonId: id, positionSec: 130 })).toEqual({
      ok: false,
      code: "not_found",
    });
    expect((await listProgress(user, COURSE)).has(id)).toBe(false);
    expect(await db.select().from(lessonProgress).where(eq(lessonProgress.lessonId, id))).toHaveLength(1); // kept for a restore

    await restoreLesson({ lessonId: id });
    expect((await listProgress(user, COURSE)).get(id)).toMatchObject({ positionSec: 120 });
    expect(await getPlayback({ lessonId: id, userId: user, ip })).toMatchObject({ ok: true, resumeSec: 120 });
  });

  it("deleteLessonForever erases a lesson in Trash with its videos and progress, and queues its files", async () => {
    const user = await makeUser();
    await grantAccess({ userId: user, courseSlug: COURSE, grantedBy: user });
    const id = await makeLesson();
    const videoId = await upload(id);
    await setPublished({ lessonId: id, published: true });
    await saveProgress({ userId: user, lessonId: id, positionSec: 10 });
    const ref = (await db.select().from(videos).where(eq(videos.id, videoId)))[0]!.providerRef;

    expect(await deleteLessonForever({ lessonId: id })).toEqual({ ok: false, code: "invalid_state" }); // still visible
    await removeLesson({ lessonId: id });
    enqueue.mockClear();
    expect(await deleteLessonForever({ lessonId: id })).toEqual({ ok: true });
    expect(await row(id)).toBeUndefined();
    expect(await db.select().from(videos).where(eq(videos.lessonId, id))).toHaveLength(0);
    expect(await db.select().from(lessonProgress).where(eq(lessonProgress.lessonId, id))).toHaveLength(0);
    expect(enqueue).toHaveBeenCalledTimes(1);
    expect(enqueue).toHaveBeenCalledWith(FILES_PURGE_JOB, { files: [{ kind: "video", ref }] }, undefined);
    expect(await deleteLessonForever({ lessonId: id })).toEqual({ ok: false, code: "not_found" });
  });
});

describe("the day-30 erase job", () => {
  async function trashed() {
    const id = await makeLesson();
    const videoId = await upload(id);
    const ref = (await db.select().from(videos).where(eq(videos.id, videoId)))[0]!.providerRef;
    await removeLesson({ lessonId: id });
    const deletedAtMs = (await row(id))!.deletedAt!.getTime();
    enqueue.mockClear();
    return { id, ref, deletedAtMs };
  }

  it("erases a lesson still in Trash and queues its files; running it twice is safe", async () => {
    const { id, ref, deletedAtMs } = await trashed();
    await purgeLesson({ lessonId: id, deletedAtMs });
    expect(await row(id)).toBeUndefined();
    expect(enqueue).toHaveBeenCalledWith(FILES_PURGE_JOB, { files: [{ kind: "video", ref }] }, undefined);
    enqueue.mockClear();
    await expect(purgeLesson({ lessonId: id, deletedAtMs })).resolves.toBeUndefined();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("does nothing if the lesson was restored", async () => {
    const { id, deletedAtMs } = await trashed();
    await restoreLesson({ lessonId: id });
    await purgeLesson({ lessonId: id, deletedAtMs });
    expect(await row(id)).toBeDefined();
    expect(enqueue).not.toHaveBeenCalled();
  });

  it("does nothing for an old job if the lesson was restored and then removed again (the new removal has its own job)", async () => {
    const { id, deletedAtMs } = await trashed();
    await restoreLesson({ lessonId: id });
    await new Promise((r) => setTimeout(r, 5)); // a later removal time
    await removeLesson({ lessonId: id });
    const second = (await row(id))!.deletedAt!.getTime();
    expect(second).toBeGreaterThan(deletedAtMs);
    await purgeLesson({ lessonId: id, deletedAtMs }); // the first job fires: too early for this removal
    expect(await row(id)).toBeDefined();
    await purgeLesson({ lessonId: id, deletedAtMs: second }); // the second job fires on its day
    expect(await row(id)).toBeUndefined();
  });

  it("never erases a visible lesson, and drops a malformed job without throwing", async () => {
    const id = await makeLesson();
    await purgeLesson({ lessonId: id, deletedAtMs: Date.now() });
    expect(await row(id)).toBeDefined();
    await expect(purgeLesson({ lessonId: "nope" })).resolves.toBeUndefined();
    await expect(purgeLesson(null)).resolves.toBeUndefined();
  });

  it("an outage while queueing the files is logged, not thrown, so the job does not loop on a lesson that is gone", async () => {
    const { id, deletedAtMs } = await trashed();
    enqueue.mockRejectedValueOnce(new Error("queue down"));
    await expect(purgeLesson({ lessonId: id, deletedAtMs })).resolves.toBeUndefined();
    expect(await row(id)).toBeUndefined();
  });
});

describe("the file purge job", () => {
  it("removes every video and resource file it is given", async () => {
    const removeVideo = vi.spyOn(video, "remove").mockResolvedValue();
    const removeResource = vi.spyOn(storage, "remove").mockResolvedValue();
    await purgeFiles({
      files: [
        { kind: "video", ref: "videos/x.mp4" },
        { kind: "resource", key: "resources/a/b.pdf" },
      ],
    });
    expect(removeVideo).toHaveBeenCalledWith("videos/x.mp4");
    expect(removeResource).toHaveBeenCalledWith("resources/a/b.pdf");
    removeVideo.mockRestore();
    removeResource.mockRestore();
  });

  it("drops a malformed payload, and lets a storage error through so the queue retries", async () => {
    const removeVideo = vi.spyOn(video, "remove").mockResolvedValue();
    await expect(purgeFiles({ files: [{ kind: "unknown" }] })).resolves.toBeUndefined();
    await expect(purgeFiles(undefined)).resolves.toBeUndefined();
    expect(removeVideo).not.toHaveBeenCalled();
    removeVideo.mockRejectedValueOnce(new Error("storage error"));
    await expect(purgeFiles({ files: [{ kind: "video", ref: "videos/y.mp4" }] })).rejects.toThrow("storage error");
    removeVideo.mockRestore();
  });
});

describe("skill vocabulary", () => {
  it("offers skills used on visible lessons, the course's own and the starters, but not skills only used in Trash", async () => {
    await makeLesson(undefined, { skills: [`Zeta ${stamp}`] });
    const gone = await makeLesson(undefined, { skills: [`Omega ${stamp}`] });
    await removeLesson({ lessonId: gone });
    const labels = (await getSkillVocabulary(COURSE)).map((v) => v.label);
    expect(labels).toContain(`Zeta ${stamp}`);
    expect(labels).not.toContain(`Omega ${stamp}`);
    expect(labels.map((l) => l.toLowerCase())).toContain("resume writing"); // a starter (or the same skill written differently)
    for (const skill of COURSES[2]!.skills) expect(labels).toContain(skill); // the course's own
    expect(new Set(labels.map((l) => l.toLowerCase())).size).toBe(labels.length); // no duplicates
  });
});

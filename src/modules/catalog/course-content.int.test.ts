// Integration test: the course page text and the computed "Skills you'll build" (docs/specs/course-content.md, section 6).
// Real catalog on real Postgres; the queue and analytics are stubbed, video and storage are the fakes. Run with: npm run test:int
import { eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";

const { enqueue } = vi.hoisted(() => ({ enqueue: vi.fn(async () => {}) }));
vi.mock("@/integrations/queue", () => ({ queue: { enqueue } }));
vi.mock("@/integrations/analytics", () => ({ analytics: { track: vi.fn() } }));
vi.mock("next/headers", () => ({ headers: async () => new Headers(), cookies: async () => ({}) }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/modules/auth/auth", () => ({ auth: {} }));

import { db } from "@/lib/db";
import { COURSES, getCourse } from "./courses";
import { courseContent, lessons } from "./schema";
import {
  completeVideoUpload,
  createLesson,
  getCourseContent,
  getCourseSummary,
  removeLesson,
  setCourseContent,
  setPublished,
  startVideoUpload,
  updateLesson,
} from "./service";

const REAL = "resume-masterclass-modules"; // its own real course in this file, emptied below
const SAMPLE = COURSES[0]!.slug;
const DESCRIPTION = "A clear description of the whole course, at least twenty characters long.";
const OUTCOMES = ["Write a one-page resume", "Pick the right format"];

beforeAll(async () => {
  expect((await getCourseSummary(REAL))?.kind).toBe("real"); // a database course (D98)
  await db.delete(lessons).where(eq(lessons.courseSlug, REAL));
  await db.delete(courseContent).where(inArray(courseContent.courseSlug, [REAL, SAMPLE]));
});

let n = 0;
async function lesson(skills: string[], opts: { publish?: boolean } = {}) {
  const res = await createLesson({
    courseSlug: REAL,
    title: `Lesson ${Date.now()}-${n++}`,
    description: "A short lesson used by the tests.",
    skills,
  });
  if (!res.ok) throw new Error(`createLesson failed: ${res.code}`);
  if (opts.publish) {
    const start = await startVideoUpload({ lessonId: res.lessonId, sizeBytes: 1_000_000 });
    if (!start.ok) throw new Error("start failed");
    const done = await completeVideoUpload({ videoId: start.videoId, durationSec: 60 });
    if (!done.ok) throw new Error("complete failed");
    expect(await setPublished({ lessonId: res.lessonId, published: true })).toEqual({ ok: true });
  }
  return res.lessonId;
}

describe("getCourseContent", () => {
  it("shows nothing (never placeholder text) for a real course with no saved text, and no skills yet", async () => {
    expect(await getCourseContent(REAL)).toEqual({ description: "", outcomes: [], skills: [], customised: false });
  });

  it("shows a sample course exactly as courses.ts has it, and nothing for an unknown slug", async () => {
    const course = getCourse(SAMPLE)!;
    expect(await getCourseContent(SAMPLE)).toEqual({
      description: course.description,
      outcomes: course.outcomes,
      skills: course.skills,
      customised: false,
    });
    expect(await getCourseContent("no-such-course")).toBeUndefined();
  });

  it("computes skills from PUBLISHED, visible lessons only: drafts and Trash add nothing", async () => {
    await lesson(["Resume writing", "Teamwork"], { publish: true });
    await lesson(["teamwork", "Networking"], { publish: true }); // duplicate merged, first spelling kept
    await lesson(["Draft only skill"]); // draft
    const trashed = await lesson(["Trashed skill"], { publish: true });
    expect((await getCourseContent(REAL))?.skills).toEqual([
      "Resume writing",
      "Teamwork",
      "Networking",
      "Trashed skill",
    ]);
    expect(await removeLesson({ lessonId: trashed })).toMatchObject({ ok: true });
    expect((await getCourseContent(REAL))?.skills).toEqual(["Resume writing", "Teamwork", "Networking"]);
  });

  it("follows an edit to a lesson's skills", async () => {
    const id = await lesson(["Old skill"], { publish: true });
    expect((await getCourseContent(REAL))?.skills).toContain("Old skill");
    expect(await updateLesson({ lessonId: id, skills: ["New skill"] })).toEqual({ ok: true });
    const skills = (await getCourseContent(REAL))!.skills;
    expect(skills).toContain("New skill");
    expect(skills).not.toContain("Old skill");
  });

  it("caps the computed list at 12", async () => {
    for (let i = 0; i < 2; i++)
      await lesson(
        Array.from({ length: 8 }, (_, j) => `Bulk skill ${i}-${j}`),
        { publish: true },
      );
    expect((await getCourseContent(REAL))!.skills).toHaveLength(12);
  });
});

describe("setCourseContent", () => {
  it("saves the text, shows it, and keeps the computed skills", async () => {
    expect(
      await setCourseContent({
        courseSlug: REAL,
        description: `  ${DESCRIPTION}  `,
        outcomes: [" Write a one-page  resume ", "", OUTCOMES[1]],
      }),
    ).toEqual({ ok: true });
    const view = (await getCourseContent(REAL))!;
    expect(view).toMatchObject({
      description: DESCRIPTION,
      outcomes: ["Write a one-page resume", OUTCOMES[1]],
      customised: true,
    });
    expect(view.skills.length).toBeGreaterThan(0);
  });

  it("a second save replaces the first (last save wins)", async () => {
    await setCourseContent({ courseSlug: REAL, description: DESCRIPTION, outcomes: OUTCOMES });
    await setCourseContent({ courseSlug: REAL, description: `${DESCRIPTION} Second.`, outcomes: ["Only one line"] });
    expect(await getCourseContent(REAL)).toMatchObject({
      description: `${DESCRIPTION} Second.`,
      outcomes: ["Only one line"],
    });
    expect(await db.select().from(courseContent).where(eq(courseContent.courseSlug, REAL))).toHaveLength(1);
  });

  it("refuses bad input and leaves the saved text alone", async () => {
    await setCourseContent({ courseSlug: REAL, description: DESCRIPTION, outcomes: OUTCOMES });
    const bad = [
      { description: "too short", outcomes: OUTCOMES },
      { description: "x".repeat(2001), outcomes: OUTCOMES },
      { description: DESCRIPTION, outcomes: [] },
      { description: DESCRIPTION, outcomes: ["", "  "] },
      { description: DESCRIPTION, outcomes: Array.from({ length: 9 }, (_, i) => `Outcome line ${i}`) },
      { description: DESCRIPTION, outcomes: ["ab"] },
      { description: DESCRIPTION, outcomes: ["x".repeat(121)] },
    ];
    for (const input of bad)
      expect(await setCourseContent({ courseSlug: REAL, ...input })).toEqual({ ok: false, code: "invalid_input" });
    expect(
      await setCourseContent({ courseSlug: "no-such-course", description: DESCRIPTION, outcomes: OUTCOMES }),
    ).toEqual({ ok: false, code: "invalid_input" });
    expect(await setCourseContent("nope")).toEqual({ ok: false, code: "invalid_input" });
    expect(await getCourseContent(REAL)).toMatchObject({ description: DESCRIPTION, outcomes: OUTCOMES });
  });

  it("refuses a sample course (they keep their demo text)", async () => {
    expect(await setCourseContent({ courseSlug: SAMPLE, description: DESCRIPTION, outcomes: OUTCOMES })).toEqual({
      ok: false,
      code: "not_found",
    });
    expect(await db.select().from(courseContent).where(eq(courseContent.courseSlug, SAMPLE))).toHaveLength(0);
  });
});

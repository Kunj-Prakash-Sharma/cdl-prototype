// The text of a course page (docs/specs/course-content.md, section 6; docs/specs/add-course.md). A sample course shows
// the text in courses.ts. A real course shows what the admin saved; with no saved text yet it shows nothing (never
// placeholder text). "Skills you'll build" is always computed from the course's published lessons. Admin functions
// assume the caller already ran requireAdmin().
import { courseSlugExists } from "./course-admin";
import { getCourse } from "./courses";
import * as repo from "./repo";
import * as s from "./schemas";
import { courseSkillsFromLessons, normalizeOutcomes } from "./skills";
import type { CatalogResult, CourseContentView } from "./types";

/** The page text for a course, or undefined for an unknown slug. Sample courses show their courses.ts text and skills. */
export async function getCourseContent(courseSlug: string): Promise<CourseContentView | undefined> {
  const real = await repo.getCourseRow(courseSlug);
  if (!real) {
    const sample = getCourse(courseSlug);
    if (!sample) return undefined;
    return { description: sample.description, outcomes: sample.outcomes, skills: sample.skills, customised: false };
  }
  const [row, lessons] = await Promise.all([
    repo.getCourseContentRow(courseSlug),
    repo.listLessonRows(courseSlug, false),
  ]);
  const skills = courseSkillsFromLessons(lessons.map((l) => l.skills)); // published, visible, in lesson order
  return row
    ? { description: row.description, outcomes: row.outcomes, skills, customised: true }
    : { description: "", outcomes: [], skills, customised: false };
}

/** Saves the description and "What you'll learn" lines. Real courses only (sample courses keep their demo text). */
export async function setCourseContent(input: unknown): Promise<CatalogResult> {
  const parsed = s.setCourseContentInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  const outcomes = normalizeOutcomes(parsed.data.outcomes);
  if (!outcomes.ok) return { ok: false, code: "invalid_input" };
  if (!(await repo.getCourseRow(parsed.data.courseSlug))) {
    // Unknown slug is invalid input (as before); a sample course exists but is not editable here.
    return { ok: false, code: (await courseSlugExists(parsed.data.courseSlug)) ? "not_found" : "invalid_input" };
  }
  await repo.upsertCourseContent(
    parsed.data.courseSlug,
    { description: parsed.data.description, outcomes: outcomes.outcomes },
    new Date(),
  );
  return { ok: true };
}

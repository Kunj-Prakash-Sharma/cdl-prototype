// The text of a real course's page (docs/specs/course-content.md, section 6). A course without a saved row shows the
// text in courses.ts; "Skills you'll build" is always computed from its published lessons. Admin functions assume the
// caller already ran requireAdmin().
import { getCourse } from "./courses";
import * as repo from "./repo";
import * as s from "./schemas";
import { courseSkillsFromLessons, normalizeOutcomes } from "./skills";
import type { CatalogResult, CourseContentView } from "./types";

/** The page text for a course, or undefined for an unknown slug. Sample courses show their courses.ts text and skills. */
export async function getCourseContent(courseSlug: string): Promise<CourseContentView | undefined> {
  const course = getCourse(courseSlug);
  if (!course) return undefined;
  if (!course.real) {
    return { description: course.description, outcomes: course.outcomes, skills: course.skills, customised: false };
  }
  const [row, lessons] = await Promise.all([repo.getCourseContentRow(courseSlug), repo.listLessonRows(courseSlug, false)]);
  const skills = courseSkillsFromLessons(lessons.map((l) => l.skills)); // published, visible, in lesson order
  return row
    ? { description: row.description, outcomes: row.outcomes, skills, customised: true }
    : { description: course.description, outcomes: course.outcomes, skills, customised: false };
}

/** Saves the description and "What you'll learn" lines. Real courses only (sample courses keep their demo text). */
export async function setCourseContent(input: unknown): Promise<CatalogResult> {
  const parsed = s.setCourseContentInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  const course = getCourse(parsed.data.courseSlug);
  if (!course?.real) return { ok: false, code: "not_found" };
  const outcomes = normalizeOutcomes(parsed.data.outcomes);
  if (!outcomes.ok) return { ok: false, code: "invalid_input" };
  await repo.upsertCourseContent(
    parsed.data.courseSlug,
    { description: parsed.data.description, outcomes: outcomes.outcomes },
    new Date(),
  );
  return { ok: true };
}

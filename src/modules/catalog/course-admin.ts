// Real courses: create, edit, publish, and the read layer that answers for BOTH kinds of course (docs/specs/add-course.md,
// D98). Sample courses stay in courses.ts; real ones are rows in `courses`. Admin functions assume the caller already ran
// requireAdmin(). Readers get a plain `CourseSummary`, never an icon component or a storage key.
import { COURSES, type Course } from "./courses";
import { isValidSlug, roundHours, validateCourseDetails, type CourseLevel } from "./course-rules";
import * as repo from "./repo";
import * as s from "./schemas";
import type { CatalogResult, CourseFormResult, CourseSummary } from "./types";

/** Sample courses only: a code entry flagged `real` is a leftover that already lives in the database. */
const samples = (): Course[] => COURSES.filter((c) => !c.real);
const isSampleSlug = (slug: string): boolean => COURSES.some((c) => c.slug === slug);

const fromSample = (c: Course): CourseSummary => ({
  slug: c.slug,
  kind: "sample",
  state: "published",
  title: c.title,
  tagline: c.tagline,
  category: c.category,
  level: c.level,
  hours: c.hours,
  price: c.price,
  listPrice: c.listPrice,
  instructorName: c.instructor.name,
  riasecTypes: c.riasecTypes,
  coverUrl: null,
});

const fromRow = (row: repo.CourseRow, seconds: number): CourseSummary => ({
  slug: row.slug,
  kind: "real",
  state: row.state,
  title: row.title,
  tagline: row.tagline,
  category: row.category as CourseSummary["category"],
  level: row.level as CourseLevel,
  hours: roundHours(seconds),
  price: row.price,
  listPrice: row.listPrice,
  instructorName: row.instructorName,
  riasecTypes: row.riasecTypes as CourseSummary["riasecTypes"],
  coverUrl: null, // signed cover links arrive with the cover image (step 5)
});

/**
 * Every course the catalog may show: published real courses (newest first), then the sample courses. Admins pass
 * `includeDrafts` to see drafts too (they come after the published real ones).
 */
export async function listCourses(opts: { includeDrafts?: boolean } = {}): Promise<CourseSummary[]> {
  const rows = await repo.listCourseRows(opts.includeDrafts ?? false);
  const seconds = await repo.videoSecondsByCourse(rows.map((r) => r.slug));
  return [...rows.map((r) => fromRow(r, seconds.get(r.slug) ?? 0)), ...samples().map(fromSample)];
}

/** One course by slug, drafts included (the caller decides who may see a draft), or undefined. */
export async function getCourseSummary(slug: string): Promise<CourseSummary | undefined> {
  const row = await repo.getCourseRow(slug);
  if (row) return fromRow(row, (await repo.videoSecondsByCourse([slug])).get(slug) ?? 0);
  const sample = samples().find((c) => c.slug === slug);
  return sample ? fromSample(sample) : undefined;
}

/** True for any course that exists, in any state. */
export async function courseSlugExists(slug: string): Promise<boolean> {
  return (await getCourseSummary(slug)) !== undefined;
}

/** Creates a DRAFT course and returns its slug. The slug is final: it is never editable afterwards. */
export async function createCourse(input: unknown): Promise<CourseFormResult<{ slug: string }>> {
  const parsed = s.createCourseInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  const { slug, ...rest } = parsed.data;
  const checked = validateCourseDetails(rest);
  if (!checked.ok) return { ok: false, code: "invalid_input", fields: checked.errors };
  if (!isValidSlug(slug)) return { ok: false, code: "invalid_input" };
  if (isSampleSlug(slug)) return { ok: false, code: "slug_taken" };
  const created = await repo.insertCourseRow(slug, checked.details, new Date());
  return created ? { ok: true, slug } : { ok: false, code: "slug_taken" };
}

/** Edits a real course's details (everything except the slug). Sample courses cannot be edited here. */
export async function updateCourse(input: unknown): Promise<CourseFormResult> {
  const parsed = s.updateCourseInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  const { slug, ...rest } = parsed.data;
  const checked = validateCourseDetails(rest);
  if (!checked.ok) return { ok: false, code: "invalid_input", fields: checked.errors };
  const updated = await repo.updateCourseRow(slug, checked.details, new Date());
  return updated ? { ok: true } : { ok: false, code: "not_found" };
}

/** Publishes a real course: needs at least one published lesson (`no_lessons`). Publishing twice is fine. */
export async function publishCourse(input: unknown): Promise<CatalogResult> {
  const parsed = s.courseSlugInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  const outcome = await repo.publishCourseRow(parsed.data.slug, new Date());
  return outcome === "ok" ? { ok: true } : { ok: false, code: outcome };
}

/** Hides a real course from learners and the catalog. Nothing is deleted and buyers keep their access. */
export async function unpublishCourse(input: unknown): Promise<CatalogResult> {
  const parsed = s.courseSlugInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  return (await repo.unpublishCourseRow(parsed.data.slug, new Date()))
    ? { ok: true }
    : { ok: false, code: "not_found" };
}

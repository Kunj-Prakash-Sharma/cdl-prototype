// Suggestions for the report: ranks the courses a learner may open now (published real courses from the database and
// the sample courses from courses.ts, D67). Never a draft. The ranking itself is pure: see suggestions.ts.
import { listCourses } from "./course-admin";
import { COURSES, type RiasecType } from "./courses";
import { rankCourses, type CourseSuggestion, type RankableCourse } from "./suggestions";

export async function coursesForInterests(
  types: readonly RiasecType[],
  limit = 3,
): Promise<{ courses: CourseSuggestion[]; fallback: boolean }> {
  const published = await listCourses();
  const candidates: RankableCourse[] = published.map((c) => ({
    slug: c.slug,
    title: c.title,
    tagline: c.tagline,
    riasecTypes: c.riasecTypes,
    learners: COURSES.find((s) => s.slug === c.slug)?.learners ?? 0, // only samples have a count; it only breaks ties
  }));
  return rankCourses(candidates, types, limit);
}

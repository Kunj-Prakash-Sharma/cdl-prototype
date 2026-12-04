// Pure course ranking for the report (E5-S3), split out so it can be unit-tested and imported without server config.
// `course-suggestions.ts` feeds it the real courses. The result carries only plain fields (no icon component), so it can
// be handed from a server page to a client component.
import type { RiasecType } from "./courses";

export type { RiasecType } from "./courses";
export type CourseSuggestion = { slug: string; title: string; tagline: string };

/** What the ranking needs to know about a course. `learners` only breaks ties (a real course has none yet). */
export type RankableCourse = {
  slug: string;
  title: string;
  tagline: string;
  riasecTypes: readonly RiasecType[];
  learners: number;
};

/** Points for a course type that matches the learner's 1st, 2nd and 3rd interest. */
const RANK_POINTS = [3, 2, 1] as const;

const slim = ({ slug, title, tagline }: RankableCourse): CourseSuggestion => ({ slug, title, tagline });

const byPopularity = (a: RankableCourse, b: RankableCourse) => b.learners - a.learners || a.slug.localeCompare(b.slug);

/**
 * Courses that suit the learner's top interests, best match first. `types` is the Holland code in rank order. A course
 * scores points for each of its types found in the code (more for a higher rank); ties go to the more popular course.
 * With no code (a flat profile) or no match, it falls back to the most popular courses and says so.
 */
export function rankCourses(
  candidates: readonly RankableCourse[],
  types: readonly RiasecType[],
  limit = 3,
): { courses: CourseSuggestion[]; fallback: boolean } {
  const points = (course: RankableCourse) =>
    course.riasecTypes.reduce((sum, type) => {
      const rank = types.indexOf(type);
      return rank === -1 ? sum : sum + (RANK_POINTS[rank] ?? 0);
    }, 0);
  const ranked = candidates
    .map((course) => ({ course, points: points(course) }))
    .filter((entry) => entry.points > 0)
    .sort((a, b) => b.points - a.points || byPopularity(a.course, b.course))
    .slice(0, limit);
  if (ranked.length === 0)
    return { courses: [...candidates].sort(byPopularity).slice(0, limit).map(slim), fallback: true };
  return { courses: ranked.map((entry) => slim(entry.course)), fallback: false };
}

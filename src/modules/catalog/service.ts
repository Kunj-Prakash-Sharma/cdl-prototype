// PUBLIC interface of modules/catalog for other modules. Courses are static sample data for now (D67); the real
// catalog (E7) will sit behind the same functions. The result carries only plain fields (no icon component), so it
// can be handed from a server page to a client component.
import { BUNDLES, COURSES, getBundle, getCourse, type Bundle, type Course, type RiasecType } from "./courses";

export type { Bundle, RiasecType } from "./courses";
export type CourseSuggestion = { slug: string; title: string; tagline: string };

/** Points for a course type that matches the learner's 1st, 2nd and 3rd interest. */
const RANK_POINTS = [3, 2, 1] as const;

const slim = ({ slug, title, tagline }: Course): CourseSuggestion => ({ slug, title, tagline });

const mostPopular = (limit: number) =>
  [...COURSES]
    .sort((a, b) => b.learners - a.learners || a.slug.localeCompare(b.slug))
    .slice(0, limit)
    .map(slim);

/**
 * Courses that suit the learner's top interests, best match first. `types` is the Holland code in rank order. A course
 * scores points for each of its types found in the code (more for a higher rank); ties go to the more popular course.
 * With no code (a flat profile) or no match, it falls back to the most popular courses and says so.
 */
export function coursesForInterests(
  types: readonly RiasecType[],
  limit = 3,
): { courses: CourseSuggestion[]; fallback: boolean } {
  const points = (course: Course) =>
    course.riasecTypes.reduce((sum, type) => {
      const rank = types.indexOf(type);
      return rank === -1 ? sum : sum + (RANK_POINTS[rank] ?? 0);
    }, 0);
  const ranked = COURSES.map((course) => ({ course, points: points(course) }))
    .filter((entry) => entry.points > 0)
    .sort(
      (a, b) =>
        b.points - a.points || b.course.learners - a.course.learners || a.course.slug.localeCompare(b.course.slug),
    )
    .slice(0, limit);
  if (ranked.length === 0) return { courses: mostPopular(limit), fallback: true };
  return { courses: ranked.map((entry) => slim(entry.course)), fallback: false };
}

// ---- Products for sale (commerce, D86, D99) ------------------------------------------------------------------------
// Prices are read here on the server only; the browser never sends an amount. Commerce snapshots what it sold on the
// order, so it does not depend on these sample prices staying the same.

export type ProductKind = "course" | "bundle";

export type ProductForSale = {
  kind: ProductKind;
  slug: string;
  title: string;
  pricePaise: number;
  /** The courses this product unlocks. A single course unlocks itself. */
  courseSlugs: string[];
};

/** Catalog prices are whole rupees; money elsewhere is integer paise. */
const toPaise = (rupees: number) => Math.round(rupees * 100);

/** A course or bundle with its server-side price in paise, or null if there is no such product. */
export function getProductForSale(kind: ProductKind, slug: string): ProductForSale | null {
  if (kind === "course") {
    const course = getCourse(slug);
    if (!course) return null;
    return {
      kind,
      slug,
      title: course.title,
      pricePaise: toPaise(course.price),
      courseSlugs: [slug],
    };
  }
  if (kind === "bundle") {
    const bundle = getBundle(slug);
    if (!bundle) return null;
    return {
      kind,
      slug,
      title: bundle.title,
      pricePaise: toPaise(bundle.price),
      courseSlugs: [...bundle.courseSlugs],
    };
  }
  return null;
}

/** Every bundle that contains this course, for the "Save with the bundle" card on the course page. */
export function bundlesForCourse(courseSlug: string): Bundle[] {
  return BUNDLES.filter((b) => b.courseSlugs.includes(courseSlug));
}

export function listBundles(): Bundle[] {
  return BUNDLES;
}

/** Course titles by slug; unknown slugs are left out. */
export function courseTitles(slugs: readonly string[]): Map<string, string> {
  const titles = new Map<string, string>();
  for (const slug of slugs) {
    const course = getCourse(slug);
    if (course) titles.set(slug, course.title);
  }
  return titles;
}

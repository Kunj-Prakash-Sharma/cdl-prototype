// Pure: what can be sold, from the sample catalog (courses.ts). No server code, no database. Public through catalog/service.ts.
import { BUNDLES, getBundle, getCourse, type Bundle } from "./courses";

export type { Bundle } from "./courses";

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

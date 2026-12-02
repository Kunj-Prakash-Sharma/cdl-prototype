import { COURSES } from "@/modules/catalog/courses";
import { listBundles } from "@/modules/catalog/service";

/** The products a coupon or offer can be limited to, as "<kind>:<slug>" values for the admin forms. */
export const PRODUCT_OPTIONS = [
  ...COURSES.map((c) => ({ value: `course:${c.slug}`, label: c.title })),
  ...listBundles().map((b) => ({ value: `bundle:${b.slug}`, label: `${b.title} (bundle)` })),
];

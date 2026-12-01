import { describe, expect, it } from "vitest";
import { BUNDLES, COURSES } from "./courses";
import { bundlesForCourse, courseTitles, coursesForInterests, getProductForSale } from "./service";

describe("coursesForInterests", () => {
  it("puts the course that matches the learner's first interest on top", () => {
    const { courses, fallback } = coursesForInterests(["I", "C", "R"]);
    expect(fallback).toBe(false);
    expect(courses[0]!.slug).toBe("data-analytics-foundations"); // types I, C: 3 + 2 points
  });

  it("scores a higher-ranked interest above a lower-ranked one", () => {
    const first = coursesForInterests(["A", "S", "E"]).courses[0]!.slug;
    expect(first).toBe("ux-design-essentials"); // A, S: 3 + 2
    const second = coursesForInterests(["S", "A", "E"]).courses[0]!.slug;
    expect(second).toBe("ux-design-essentials"); // A, S: 2 + 3, same total, more popular than communication (S, E: 3 + 1)
  });

  it("returns at most `limit` courses, none with zero matching types", () => {
    const { courses } = coursesForInterests(["R", "I", "A"], 2);
    expect(courses).toHaveLength(2);
    const matching = new Set(
      COURSES.filter((c) => c.riasecTypes.some((t) => ["R", "I", "A"].includes(t))).map((c) => c.slug),
    );
    for (const course of courses) expect(matching.has(course.slug)).toBe(true);
  });

  it("falls back to the most popular courses for a flat profile (no code), and says so", () => {
    const { courses, fallback } = coursesForInterests([]);
    expect(fallback).toBe(true);
    const popular = [...COURSES]
      .sort((a, b) => b.learners - a.learners)
      .slice(0, 3)
      .map((c) => c.slug);
    expect(courses.map((c) => c.slug)).toEqual(popular);
  });

  it("hands out plain fields only (no icon component, price or learner count) so a client component can take them", () => {
    const [course] = coursesForInterests(["I"]).courses;
    expect(Object.keys(course!).sort()).toEqual(["slug", "tagline", "title"]);
    expect(() => JSON.stringify(course)).not.toThrow();
  });

  it("gives every sample course at least one interest type", () => {
    for (const course of COURSES) expect(course.riasecTypes.length).toBeGreaterThan(0);
  });
});

describe("products for sale", () => {
  it("prices a course in paise and has it unlock itself", () => {
    const course = COURSES[0]!;
    expect(getProductForSale("course", course.slug)).toEqual({
      kind: "course",
      slug: course.slug,
      title: course.title,
      pricePaise: course.price * 100,
      courseSlugs: [course.slug],
    });
  });

  it("prices a bundle at its fixed price and lists every course it unlocks", () => {
    const bundle = BUNDLES[0]!;
    const product = getProductForSale("bundle", bundle.slug)!;
    expect(product.pricePaise).toBe(bundle.price * 100);
    expect(product.courseSlugs).toEqual(bundle.courseSlugs);
    expect(Number.isInteger(product.pricePaise)).toBe(true);
  });

  it("returns null for an unknown slug, or a slug of the other kind", () => {
    expect(getProductForSale("course", "no-such-course")).toBeNull();
    expect(getProductForSale("bundle", "no-such-bundle")).toBeNull();
    expect(getProductForSale("bundle", COURSES[0]!.slug)).toBeNull();
    expect(getProductForSale("course", BUNDLES[0]!.slug)).toBeNull();
  });

  it("finds the bundles that contain a course", () => {
    const bundle = BUNDLES[0]!;
    const slug = bundle.courseSlugs[0]!;
    expect(bundlesForCourse(slug).map((b) => b.slug)).toContain(bundle.slug);
    for (const b of bundlesForCourse(slug)) expect(b.courseSlugs).toContain(slug);
    expect(bundlesForCourse("no-such-course")).toEqual([]);
  });

  it("keeps sample bundles valid: real courses, no slug clash with a course, at least ₹1, cheaper than its courses bought one by one", () => {
    const courseSlugs = new Set(COURSES.map((c) => c.slug));
    for (const b of BUNDLES) {
      expect(courseSlugs.has(b.slug)).toBe(false);
      expect(b.courseSlugs.length).toBeGreaterThan(1);
      for (const slug of b.courseSlugs) expect(courseSlugs.has(slug)).toBe(true);
      expect(b.price).toBeGreaterThanOrEqual(1);
      const separately = b.courseSlugs.reduce((sum, slug) => sum + COURSES.find((c) => c.slug === slug)!.price, 0);
      expect(b.price).toBeLessThan(separately);
    }
  });

  it("gives course titles by slug, skipping unknown ones", () => {
    const titles = courseTitles([COURSES[0]!.slug, "no-such-course"]);
    expect(titles.get(COURSES[0]!.slug)).toBe(COURSES[0]!.title);
    expect(titles.has("no-such-course")).toBe(false);
  });
});

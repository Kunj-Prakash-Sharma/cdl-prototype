import { describe, expect, it } from "vitest";
import {
  COURSE_SLUG_MAX,
  initialsOf,
  isValidSlug,
  roundHours,
  suggestSlug,
  validateCourseDetails,
} from "./course-rules";

const good = {
  title: "Public Speaking Basics",
  tagline: "Speak clearly and calmly in front of any group.",
  category: "Communication",
  level: "Beginner",
  price: 999,
  listPrice: 1999,
  instructorName: "Priya Sharma",
};

describe("isValidSlug", () => {
  it("accepts lower-case words joined by single hyphens", () => {
    expect(isValidSlug("public-speaking-101")).toBe(true);
    expect(isValidSlug("abc")).toBe(true);
  });
  it.each(["ab", "Public-Speaking", "-lead", "trail-", "double--hyphen", "has space", "under_score", "émile", ""])(
    "refuses %j",
    (slug) => expect(isValidSlug(slug)).toBe(false),
  );
  it("refuses more than 60 characters", () => {
    expect(isValidSlug("a".repeat(COURSE_SLUG_MAX))).toBe(true);
    expect(isValidSlug("a".repeat(COURSE_SLUG_MAX + 1))).toBe(false);
  });
});

describe("suggestSlug", () => {
  it("turns a title into a slug", () => {
    expect(suggestSlug("Public Speaking: the Basics!")).toBe("public-speaking-the-basics");
  });
  it("drops accents and edge hyphens", () => {
    expect(suggestSlug("  Café Résumé -- Guide ")).toBe("cafe-resume-guide");
  });
  it("cuts a long title at a word boundary within 60 characters", () => {
    const slug = suggestSlug("word ".repeat(30));
    expect(slug.length).toBeLessThanOrEqual(COURSE_SLUG_MAX);
    expect(isValidSlug(slug)).toBe(true);
    expect(slug.endsWith("-")).toBe(false);
  });
  it("gives an empty string when nothing usable is left", () => {
    expect(suggestSlug("!!! ???")).toBe("");
    expect(isValidSlug(suggestSlug("!!!"))).toBe(false);
  });
});

describe("initialsOf", () => {
  it("uses first and last word", () => {
    expect(initialsOf("Priya Sharma")).toBe("PS");
    expect(initialsOf("Dr. Anil Kumar Rao")).toBe("DR");
  });
  it("uses two letters of a single word and handles blanks", () => {
    expect(initialsOf("Madonna")).toBe("MA");
    expect(initialsOf("   ")).toBe("");
  });
});

describe("roundHours", () => {
  it("is 0 with no video time and at least half an hour otherwise", () => {
    expect(roundHours(0)).toBe(0);
    expect(roundHours(-5)).toBe(0);
    expect(roundHours(60)).toBe(0.5);
  });
  it("rounds to the nearest half hour", () => {
    expect(roundHours(3600)).toBe(1);
    expect(roundHours(3600 + 1000)).toBe(1.5); // 1h 17m is nearer 1.5 than 1
    expect(roundHours(3600 + 800)).toBe(1); // 1h 13m is nearer 1
    expect(roundHours(3 * 3600)).toBe(3);
  });
});

describe("validateCourseDetails", () => {
  it("accepts good details and cleans the text", () => {
    const res = validateCourseDetails({ ...good, title: "  Public   Speaking Basics ", riasecTypes: ["E", "S", "E"] });
    expect(res).toEqual({
      ok: true,
      details: { ...good, riasecTypes: ["E", "S"] },
    });
  });
  it("reports every bad field at once", () => {
    const res = validateCourseDetails({
      title: "ab",
      tagline: "",
      category: "Cooking",
      level: "Expert",
      price: -1,
      listPrice: 1.5,
      instructorName: "x",
    });
    expect(res).toEqual({
      ok: false,
      errors: {
        title: "too_short",
        tagline: "required",
        category: "invalid",
        level: "invalid",
        price: "invalid",
        listPrice: "invalid",
        instructorName: "too_short",
      },
    });
  });
  it("refuses a list price below the price, and accepts equal", () => {
    expect(validateCourseDetails({ ...good, price: 2000, listPrice: 1999 })).toEqual({
      ok: false,
      errors: { listPrice: "list_below_price" },
    });
    expect(validateCourseDetails({ ...good, price: 1999, listPrice: 1999 }).ok).toBe(true);
  });
  it("accepts a free course and refuses prices above the limit", () => {
    expect(validateCourseDetails({ ...good, price: 0, listPrice: 0 }).ok).toBe(true);
    expect(validateCourseDetails({ ...good, price: 100_001, listPrice: 100_001 }).ok).toBe(false);
  });
  it("checks text lengths", () => {
    expect(validateCourseDetails({ ...good, tagline: "x".repeat(161) })).toMatchObject({
      ok: false,
      errors: { tagline: "too_long" },
    });
    expect(validateCourseDetails({ ...good, title: 42 })).toMatchObject({ ok: false, errors: { title: "required" } });
  });
  it("allows at most three interest types, only the six letters", () => {
    expect(validateCourseDetails({ ...good, riasecTypes: ["R", "I", "A", "S"] })).toMatchObject({
      ok: false,
      errors: { riasecTypes: "too_long" },
    });
    expect(validateCourseDetails({ ...good, riasecTypes: ["X"] })).toMatchObject({
      ok: false,
      errors: { riasecTypes: "invalid" },
    });
    expect(validateCourseDetails({ ...good, riasecTypes: "E" })).toMatchObject({ ok: false });
    expect(validateCourseDetails({ ...good, riasecTypes: [] })).toMatchObject({ ok: true });
  });
});

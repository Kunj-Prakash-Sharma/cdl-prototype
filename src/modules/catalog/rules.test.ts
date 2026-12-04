import { describe, expect, it } from "vitest";
import {
  clampPosition,
  decideAccess,
  decideResourceAccess,
  isCompleted,
  reorder,
  resumePosition,
  assignPositions,
  isSameLessonSet,
} from "./rules";

const base = { published: true, hasReadyVideo: true, isPreview: false, loggedIn: true, entitled: true };

describe("decideResourceAccess", () => {
  const ok = { available: true, loggedIn: true, isPreview: false, entitled: true };
  it("lets an entitled learner download", () => {
    expect(decideResourceAccess(ok)).toEqual({ ok: true });
  });
  it("always needs a login, even for a free preview lesson", () => {
    expect(decideResourceAccess({ ...ok, loggedIn: false, isPreview: true, entitled: false })).toEqual({
      ok: false,
      code: "login_required",
    });
    expect(decideResourceAccess({ ...ok, loggedIn: false })).toEqual({ ok: false, code: "login_required" });
  });
  it("lets a logged-in learner download a preview lesson's file without buying", () => {
    expect(decideResourceAccess({ ...ok, isPreview: true, entitled: false })).toEqual({ ok: true });
  });
  it("refuses a logged-in learner without an entitlement on a paid lesson", () => {
    expect(decideResourceAccess({ ...ok, entitled: false })).toEqual({ ok: false, code: "not_entitled" });
  });
  it("says not found when the file is not available, before asking anyone to log in", () => {
    expect(decideResourceAccess({ ...ok, available: false })).toEqual({ ok: false, code: "not_found" });
    expect(decideResourceAccess({ ...ok, available: false, loggedIn: false })).toEqual({
      ok: false,
      code: "not_found",
    });
  });
});

describe("decideAccess", () => {
  it("lets anyone watch a preview", () => {
    expect(decideAccess({ ...base, isPreview: true, loggedIn: false, entitled: false })).toEqual({ ok: true });
  });
  it("asks a guest/anonymous visitor to log in for a paid lesson", () => {
    expect(decideAccess({ ...base, loggedIn: false, entitled: false })).toEqual({ ok: false, code: "login_required" });
  });
  it("refuses a logged-in learner without an entitlement", () => {
    expect(decideAccess({ ...base, entitled: false })).toEqual({ ok: false, code: "not_entitled" });
  });
  it("lets an entitled learner in", () => {
    expect(decideAccess(base)).toEqual({ ok: true });
  });
  it("hides an unpublished lesson, even a preview, even from an entitled learner", () => {
    expect(decideAccess({ ...base, published: false })).toEqual({ ok: false, code: "not_found" });
    expect(decideAccess({ ...base, published: false, isPreview: true })).toEqual({ ok: false, code: "not_found" });
  });
  it("says unavailable when there is no ready video", () => {
    expect(decideAccess({ ...base, hasReadyVideo: false })).toEqual({ ok: false, code: "unavailable" });
  });
  it("checks 'not found' before asking to log in", () => {
    expect(decideAccess({ ...base, published: false, loggedIn: false, entitled: false })).toEqual({
      ok: false,
      code: "not_found",
    });
  });
});

describe("resumePosition", () => {
  it("is 0 with nothing saved", () => {
    expect(resumePosition(undefined, 600)).toBe(0);
    expect(resumePosition(0, 600)).toBe(0);
  });
  it("resumes at the saved position", () => {
    expect(resumePosition(120, 600)).toBe(120);
    expect(resumePosition(594, 600)).toBe(594);
  });
  it("is 0 within 5 seconds of the end", () => {
    expect(resumePosition(595, 600)).toBe(0);
    expect(resumePosition(600, 600)).toBe(0);
  });
  it("is 0 when the saved position is beyond a shorter replacement video", () => {
    expect(resumePosition(900, 300)).toBe(0);
  });
});

describe("clampPosition and isCompleted", () => {
  it("clamps into [0, duration] and drops fractions", () => {
    expect(clampPosition(-5, 100)).toBe(0);
    expect(clampPosition(250, 100)).toBe(100);
    expect(clampPosition(42.9, 100)).toBe(42);
  });
  it("completes at 90% and not before", () => {
    expect(isCompleted(89, 100)).toBe(false);
    expect(isCompleted(90, 100)).toBe(true);
    expect(isCompleted(100, 100)).toBe(true);
  });
});

describe("reorder", () => {
  const ids = ["a", "b", "c"];
  it("moves up and down", () => {
    expect(reorder(ids, "b", "up")).toEqual(["b", "a", "c"]);
    expect(reorder(ids, "b", "down")).toEqual(["a", "c", "b"]);
  });
  it("is a no-op past the ends and for unknown ids", () => {
    expect(reorder(ids, "a", "up")).toEqual(ids);
    expect(reorder(ids, "c", "down")).toEqual(ids);
    expect(reorder(ids, "zzz", "up")).toEqual(ids);
  });
  it("does not change the input array", () => {
    reorder(ids, "b", "up");
    expect(ids).toEqual(["a", "b", "c"]);
  });
});

describe("isSameLessonSet", () => {
  it("accepts the same lessons in any order", () => {
    expect(isSameLessonSet(["a", "b", "c"], ["c", "a", "b"])).toBe(true);
  });
  it("refuses a missing, extra, unknown or repeated id", () => {
    expect(isSameLessonSet(["a", "b", "c"], ["a", "b"])).toBe(false); // one lesson dropped
    expect(isSameLessonSet(["a", "b"], ["a", "b", "c"])).toBe(false); // a lesson that is not visible
    expect(isSameLessonSet(["a", "b"], ["a", "x"])).toBe(false);
    expect(isSameLessonSet(["a", "b", "c"], ["a", "a", "b"])).toBe(false); // same length, repeated id
  });
});

describe("assignPositions", () => {
  it("hands the held numbers out in the new order, gaps included", () => {
    expect([...assignPositions([2, 5, 9], ["c", "a", "b"])]).toEqual([
      ["c", 2],
      ["a", 5],
      ["b", 9],
    ]);
  });
  it("does not trust the order of the numbers it is given", () => {
    expect(assignPositions([9, 2, 5], ["x", "y", "z"]).get("x")).toBe(2);
  });
});

import { describe, expect, it } from "vitest";
import { daysUntil, eraseLabel, isSoon, summariseTrash } from "./erase-days";

const NOW = "2026-12-01T12:00:00.000Z";
const inHours = (h: number) => new Date(Date.parse(NOW) + h * 3_600_000).toISOString();

describe("daysUntil", () => {
  it("rounds up, so a few hours left is one day", () => {
    expect(daysUntil(inHours(3), NOW)).toBe(1);
    expect(daysUntil(inHours(24), NOW)).toBe(1);
    expect(daysUntil(inHours(25), NOW)).toBe(2);
    expect(daysUntil(inHours(24 * 30), NOW)).toBe(30);
  });
  it("is 0 at the moment and never negative", () => {
    expect(daysUntil(NOW, NOW)).toBe(0);
    expect(daysUntil(inHours(-50), NOW)).toBe(0);
  });
});

describe("labels", () => {
  it("says today, 1 day, N days", () => {
    expect(eraseLabel(0)).toBe("Erased today");
    expect(eraseLabel(1)).toBe("Erased in 1 day");
    expect(eraseLabel(4)).toBe("Erased in 4 days");
  });
  it("highlights up to 3 days", () => {
    expect(isSoon(3)).toBe(true);
    expect(isSoon(4)).toBe(false);
  });
});

describe("summariseTrash", () => {
  it("is empty for no lessons", () => {
    expect(summariseTrash([], NOW)).toEqual({ count: 0, soonestDays: null, soonestCount: 0 });
  });
  it("counts the lessons that go on the soonest day", () => {
    const items = [{ eraseOn: inHours(40) }, { eraseOn: inHours(30) }, { eraseOn: inHours(24 * 20) }];
    expect(summariseTrash(items, NOW)).toEqual({ count: 3, soonestDays: 2, soonestCount: 2 });
  });
});

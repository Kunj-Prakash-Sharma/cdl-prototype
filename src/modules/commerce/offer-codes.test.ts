import { describe, expect, it } from "vitest";
import { generateCodes, randomPart } from "./offer-codes";
import { CODE_ALPHABET, CODE_RANDOM_LENGTH, normalizeOfferCode } from "./offers";
import { parseBatch, parseCodeListFilters, parseOfferListFilters } from "./admin-offers";

describe("randomPart", () => {
  it("is six characters from the look-alike-free alphabet", () => {
    for (let i = 0; i < 200; i++) {
      const part = randomPart();
      expect(part).toHaveLength(CODE_RANDOM_LENGTH);
      for (const c of part) expect(CODE_ALPHABET).toContain(c);
    }
  });
});

describe("generateCodes", () => {
  it("makes the number asked for, all different, each a valid canonical code with the prefix", () => {
    const codes = generateCodes("DPSIND", 2000);
    expect(codes).toHaveLength(2000);
    expect(new Set(codes).size).toBe(2000);
    for (const code of codes) {
      expect(code.startsWith("DPSIND")).toBe(true);
      expect(normalizeOfferCode(code)).toBe(code);
    }
  });

  it("skips codes already taken", () => {
    let n = 0;
    const counter = () => n++ % CODE_ALPHABET.length; // deterministic, cycling
    const first = generateCodes("AB", 1, new Set(), counter)[0]!;
    n = 0;
    const next = generateCodes("AB", 1, new Set([first]), counter);
    expect(next).toHaveLength(1);
    expect(next[0]).not.toBe(first);
  });

  it("stops instead of looping forever on a broken random source", () => {
    expect(generateCodes("AB", 5, new Set(), () => 0)).toHaveLength(1);
  });
});

describe("admin offer filters", () => {
  it("never trusts the URL", () => {
    expect(parseOfferListFilters({ q: "  DPS ", page: "x" })).toEqual({ q: "DPS", page: 1 });
    expect(parseOfferListFilters({ q: ["a", "b"], page: "3" })).toEqual({ q: "a", page: 3 });
    expect(parseCodeListFilters({ state: "reserved", page: "2" })).toEqual({ state: "reserved", page: 2 });
    expect(parseCodeListFilters({ state: "drop table", page: "-4" })).toEqual({ state: "all", page: 1 });
    expect(parseBatch("2")).toBe(2);
    expect(parseBatch("0")).toBeNull();
    expect(parseBatch("abc")).toBeNull();
    expect(parseBatch(undefined)).toBeNull();
  });
});

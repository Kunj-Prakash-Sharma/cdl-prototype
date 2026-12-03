import { describe, expect, it } from "vitest";
import {
  checkPhoneList,
  columnName,
  hasHeaderRow,
  maskCell,
  phoneColumns,
  pickPhoneColumn,
  readPhoneCell,
  splitPasted,
  type Cell,
} from "./phone-list";

const VALID = { ok: true, e164: "+919876543210" };

describe("readPhoneCell", () => {
  it.each<[string, Cell]>([
    ["plain 10 digits", "9876543210"],
    ["+91 with spaces", "+91 98765 43210"],
    ["leading 0 and a dash", "098765-43210"],
    ["91 prefix", "919876543210"],
    ["leading apostrophe (Excel text)", "'9876543210"],
    ["numeric cell", 9876543210],
    ["numeric cell with 91", 919876543210],
    ["0091 prefix", "0091 98765 43210"],
    ["non-breaking spaces", "98765\u00A043210"],
    ["zero-width spaces", "\u200B9876543210\uFEFF"],
    ["dots", "98765.43210"],
    ["brackets", "(+91) 98765 43210"],
    ["surrounding spaces", "  9876543210  "],
    ["a word next to it", "Mob: 9876543210"],
  ])("accepts %s", (_, cell) => {
    expect(readPhoneCell(cell)).toEqual(VALID);
  });

  it.each<[string, Cell]>([
    ["scientific notation", "9.87654E+09"],
    ["lower-case scientific", "9.87654e+09"],
    ["numeric cell that is not whole", 9876543210.5],
    ["numeric cell over 15 digits", 9876543210123456],
    ["a text run over 15 digits", "98765432101234567"],
  ])("refuses %s as shortened", (_, cell) => {
    expect(readPhoneCell(cell)).toEqual({ ok: false, reason: "shortened" });
  });

  it.each<[string, Cell]>([
    ["two mobiles with a slash", "98765 43210 / 91234 56789"],
    ["two mobiles with a comma", "9876543210, 9123456789"],
    ["two mobiles, the second with +91", "9876543210 +91 9123456789"],
  ])("refuses %s as two numbers", (_, cell) => {
    expect(readPhoneCell(cell)).toEqual({ ok: false, reason: "two_numbers" });
  });

  it("treats the same number written twice as one", () => {
    expect(readPhoneCell("9876543210 / +91 98765 43210")).toEqual(VALID);
  });

  it.each<[string, Cell]>([
    ["a landline (Mumbai)", "022 2345 6789"],
    ["too few digits", "98765 4321"],
    ["too many digits", "98765432101"],
    ["starts with 5", "5876543210"],
    ["starts with 0 after the prefix", "+91 0876543210"],
    ["a US number", "+1 415 555 0123"],
    ["a UK mobile with +44", "+44 7911 123456"],
    ["a UK mobile with 0044", "0044 7911 123456"],
    ["letters only", "Asha Sharma"],
    ["a boolean", true],
    ["a date", new Date("2026-12-03")],
    ["a negative number", -9876543210],
  ])("refuses %s as not a mobile", (_, cell) => {
    expect(readPhoneCell(cell)).toEqual({ ok: false, reason: "not_mobile" });
  });

  it.each<[string, Cell]>([
    ["null", null],
    ["undefined", undefined],
    ["an empty string", ""],
    ["only spaces", "   "],
    ["only non-breaking spaces", "\u00A0\u00A0"],
    ["only an apostrophe", "'"],
  ])("treats %s as empty", (_, cell) => {
    expect(readPhoneCell(cell)).toEqual({ ok: false, reason: "empty" });
  });
});

describe("checkPhoneList", () => {
  it("gives one result per cell; a repeated number points to its first row", () => {
    expect(checkPhoneList(["9876543210", "", "12345", "+91 98765 43210", "9123456789", "098765-43210"])).toEqual([
      { status: "valid", e164: "+919876543210" },
      { status: "empty" },
      { status: "invalid", reason: "not_mobile" },
      { status: "duplicate", of: 0 },
      { status: "valid", e164: "+919123456789" },
      { status: "duplicate", of: 0 },
    ]);
  });

  it("returns nothing for no cells", () => {
    expect(checkPhoneList([])).toEqual([]);
  });
});

describe("hasHeaderRow", () => {
  it("is a header when the first row has text but no valid number", () => {
    expect(
      hasHeaderRow([
        ["Name", "Mobile"],
        ["Asha", "9876543210"],
      ]),
    ).toBe(true);
  });
  it("is data when the first row has a valid number", () => {
    expect(hasHeaderRow([["Asha", "9876543210"]])).toBe(false);
  });
  it("is not a header when the first row is empty", () => {
    expect(
      hasHeaderRow([
        ["", null],
        ["Asha", "9876543210"],
      ]),
    ).toBe(false);
  });
  it("is false for no rows", () => {
    expect(hasHeaderRow([])).toBe(false);
  });
});

describe("pickPhoneColumn", () => {
  it("picks the column whose header names a phone", () => {
    const rows: Cell[][] = [
      ["Parent mobile", "Student mobile"],
      ["9123456789", "9876543210"],
      ["", "9876543211"],
    ];
    // Both headers match; the named column with more valid numbers wins.
    expect(pickPhoneColumn(rows)).toBe(1);
  });

  it("prefers a named column over one with more numbers", () => {
    const rows: Cell[][] = [
      ["Other", "WhatsApp"],
      ["9123456789", "9876543210"],
      ["9123456780", ""],
    ];
    expect(pickPhoneColumn(rows)).toBe(1);
  });

  it("ignores a named column with no valid numbers (Contact person, Roll number)", () => {
    const rows: Cell[][] = [
      ["Contact person", "Roll number", "Cell"],
      ["Asha", "12", "9876543210"],
    ];
    expect(pickPhoneColumn(rows)).toBe(2);
  });

  it("falls back to the column with the most valid numbers when there is no header", () => {
    const rows: Cell[][] = [
      ["Asha", 9876543210, "9123456789"],
      ["Ravi", "x", "9123456788"],
    ];
    expect(pickPhoneColumn(rows)).toBe(2);
  });

  it("is null when no column has a valid number", () => {
    expect(pickPhoneColumn([["Name"], ["Asha"]])).toBeNull();
  });
});

describe("phoneColumns", () => {
  it("lists filled columns with header, count and two masked samples", () => {
    const rows: Cell[][] = [
      ["Name", "Mobile"],
      ["Asha Sharma", "9876543210"],
      ["Ravi", "9123456789"],
      ["Meena", ""],
    ];
    expect(phoneColumns(rows)).toEqual([
      { index: 0, label: "A: Name", valid: 0, samples: ["••••••arma", "••••"] },
      { index: 1, label: "B: Mobile", valid: 2, samples: ["••••••3210", "••••••6789"] },
    ]);
  });

  it("names columns by letter when there is no header", () => {
    expect(phoneColumns([["9876543210"]])[0]!.label).toBe("Column A");
  });
});

describe("helpers", () => {
  it("names spreadsheet columns", () => {
    expect([0, 1, 25, 26, 27, 51, 52].map(columnName)).toEqual(["A", "B", "Z", "AA", "AB", "AZ", "BA"]);
  });

  it("masks a cell to its last 4 characters", () => {
    expect(maskCell("9876543210")).toBe("••••••3210");
    expect(maskCell(9876543210)).toBe("••••••3210");
    expect(maskCell("12")).toBe("••••");
    expect(maskCell(null)).toBe("••••");
  });

  it("splits pasted numbers on lines, commas and semicolons", () => {
    expect(splitPasted("9876543210\r\n 9123456789 ,\n\n9123456788;9123456787")).toEqual([
      "9876543210",
      "9123456789",
      "9123456788",
      "9123456787",
    ]);
  });
});

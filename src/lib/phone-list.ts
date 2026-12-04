// PURE, client-safe: reading students' mobile numbers from an institution's sheet or a pasted list (D107,
// docs/specs/institution-phone-lists.md). The admin's browser runs it to preview a file, and the server runs it again on
// every value it receives (never trust the browser). No imports beyond the shared phone rule, no Node APIs, no clock.
import { normalizePhone } from "./phone";

/** One cell as a sheet reader hands it over (`.xlsx` cells may be numbers, booleans or dates; `.csv` cells are text). */
export type Cell = string | number | boolean | Date | null | undefined;

export const PHONE_CELL_REASONS = ["shortened", "two_numbers", "not_mobile"] as const;
export type PhoneCellReason = (typeof PHONE_CELL_REASONS)[number];

export type PhoneCellResult = { ok: true; e164: string } | { ok: false; reason: PhoneCellReason | "empty" };

/** Fixed wording for each reason; the admin screen and the problem-rows download use the same text. */
export const PHONE_CELL_MESSAGES: Record<PhoneCellReason, string> = {
  shortened: "Excel shortened this number. Format the column as Text and export again.",
  two_numbers: "Two numbers in one cell. Put one number per row.",
  not_mobile: "Not an Indian mobile number (10 digits, starting with 6 to 9).",
};

export const duplicateMessage = (firstRow: number) =>
  `Same number as row ${firstRow}. If siblings share a number, give one of them a plain code.`;

const ZERO_WIDTH = /[\u200B-\u200D\u2060\uFEFF]/g;
const WIDE_SPACE = /[\u00A0\u2007\u202F]/g;
/** `9.87654E+09`: what Excel writes for a long number in a narrow "General" column. */
const SCIENTIFIC = /^[+-]?\d+(?:[.,]\d+)?e[+-]?\d+$/i;
/** Excel keeps 15 significant digits; anything longer has lost its end. */
const MAX_EXCEL_DIGITS = 15;
/** The longest one number can be: 0091 + 10 digits. */
const MAX_GROUP_DIGITS = 14;
const EMPTY = { ok: false, reason: "empty" } as const;
const fail = (reason: PhoneCellReason) => ({ ok: false, reason }) as const;

/**
 * One cell → a +91 mobile, or why not. Empty cells are `empty` (skipped, not counted as invalid). Steps: a numeric cell
 * that is not a whole number or has more than 15 digits was shortened by Excel. Text loses a leading `'`, zero-width
 * characters and odd spaces; scientific notation was shortened. A leading `+` or `00` must be India's (`+91`, `0091`):
 * any other country code is refused, or `+44 7911 123456` would read as the Indian `7911123456`. The digit runs are then
 * grouped left to right, each group the longest valid mobile it can be: one distinct mobile is valid, two or more is
 * `two_numbers`, none is `not_mobile`.
 */
export function readPhoneCell(raw: Cell): PhoneCellResult {
  if (raw == null) return EMPTY;
  if (typeof raw === "boolean" || raw instanceof Date) return fail("not_mobile");
  let text: string;
  if (typeof raw === "number") {
    if (!Number.isFinite(raw) || !Number.isInteger(raw) || Math.abs(raw) >= 10 ** MAX_EXCEL_DIGITS) {
      return fail("shortened");
    }
    if (raw < 0) return fail("not_mobile");
    text = String(raw);
  } else {
    text = raw;
  }
  let s = text.replace(ZERO_WIDTH, "").replace(WIDE_SPACE, " ").trim();
  if (s.startsWith("'")) s = s.slice(1).trim();
  if (s === "") return EMPTY;
  if (SCIENTIFIC.test(s.replace(/\s/g, ""))) return fail("shortened");

  const runs = s.match(/\d+/g) ?? [];
  if (runs.length === 0) return fail("not_mobile");
  if (runs.some((run) => run.length > MAX_EXCEL_DIGITS)) return fail("shortened");
  const all = runs.join("");
  if (s.startsWith("+") && !all.startsWith("91")) return fail("not_mobile");
  if (all.startsWith("00") && !all.startsWith("0091")) return fail("not_mobile");

  const found = new Set<string>();
  let i = 0;
  while (i < runs.length) {
    let acc = "";
    let match: { e164: string; end: number } | null = null;
    for (let j = i; j < runs.length; j++) {
      acc += runs[j];
      if (acc.length > MAX_GROUP_DIGITS) break;
      const e164 = normalizePhone(acc);
      if (e164) match = { e164, end: j };
    }
    if (match) {
      found.add(match.e164);
      i = match.end + 1;
    } else {
      i++;
    }
  }
  if (found.size === 0) return fail("not_mobile");
  if (found.size > 1) return fail("two_numbers");
  return { ok: true, e164: [...found][0]! };
}

export type PhoneRowResult =
  | { status: "valid"; e164: string }
  | { status: "invalid"; reason: PhoneCellReason }
  | { status: "duplicate"; of: number } // `of` = index of the first cell with the same number
  | { status: "empty" };

/** One result per cell, in order. The same number twice: the first cell keeps it, later ones are duplicates. */
export function checkPhoneList(cells: readonly Cell[]): PhoneRowResult[] {
  const first = new Map<string, number>();
  return cells.map((cell, index): PhoneRowResult => {
    const read = readPhoneCell(cell);
    if (!read.ok) return read.reason === "empty" ? { status: "empty" } : { status: "invalid", reason: read.reason };
    const seen = first.get(read.e164);
    if (seen != null) return { status: "duplicate", of: seen };
    first.set(read.e164, index);
    return { status: "valid", e164: read.e164 };
  });
}

const isValid = (cell: Cell) => readPhoneCell(cell).ok;
const isBlank = (cell: Cell) => {
  const read = readPhoneCell(cell);
  return !read.ok && read.reason === "empty";
};

/** A first row with something in it but no valid number anywhere is a header ("Name", "Mobile"…) and is skipped. */
export function hasHeaderRow(rows: readonly (readonly Cell[])[]): boolean {
  const top = rows[0];
  return top != null && top.some((cell) => !isBlank(cell)) && !top.some(isValid);
}

const HEADER = /mobile|phone|contact|number|whatsapp|mob\b|ph\b/i;

const widthOf = (rows: readonly (readonly Cell[])[]) => rows.reduce((max, row) => Math.max(max, row.length), 0);

function validCount(rows: readonly (readonly Cell[])[], column: number): number {
  let n = 0;
  for (const row of rows) if (isValid(row[column])) n++;
  return n;
}

/**
 * Which column holds the numbers: among the columns with at least one valid number, a header that names a phone
 * (`Mobile`, `Phone`, `Contact`…) first, else the most valid numbers. Null when no column has a valid number. A header
 * match alone is not enough: "Contact person" or "Roll number" hold no mobiles.
 */
export function pickPhoneColumn(rows: readonly (readonly Cell[])[]): number | null {
  const header = hasHeaderRow(rows) ? rows[0]! : null;
  const data = header ? rows.slice(1) : rows;
  let best: { column: number; named: boolean; valid: number } | null = null;
  for (let column = 0; column < widthOf(rows); column++) {
    const valid = validCount(data, column);
    if (valid === 0) continue;
    const named = header != null && HEADER.test(String(header[column] ?? ""));
    const better = !best || (named && !best.named) || (named === best.named && valid > best.valid);
    if (better) best = { column, named, valid };
  }
  return best?.column ?? null;
}

/** "A", "B", … "Z", "AA": a column as a spreadsheet names it. */
export function columnName(index: number): string {
  let name = "";
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
}

/** A cell for the admin's screen with all but its last 4 characters hidden: `••••••3210`. */
export function maskCell(raw: Cell): string {
  const text = raw instanceof Date ? raw.toISOString().slice(0, 10) : String(raw ?? "").trim();
  return text.length <= 4 ? "••••" : `••••••${text.slice(-4)}`;
}

export type PhoneColumn = { index: number; label: string; valid: number; samples: string[] };

/** The columns the admin can pick from: header (or letter), how many valid numbers, and two masked sample values. */
export function phoneColumns(rows: readonly (readonly Cell[])[]): PhoneColumn[] {
  const header = hasHeaderRow(rows) ? rows[0]! : null;
  const data = header ? rows.slice(1) : rows;
  const columns: PhoneColumn[] = [];
  for (let index = 0; index < widthOf(rows); index++) {
    const filled = data.map((row) => row[index]).filter((cell) => !isBlank(cell));
    if (filled.length === 0) continue;
    const title = header ? String(header[index] ?? "").trim() : "";
    columns.push({
      index,
      label: title ? `${columnName(index)}: ${title.slice(0, 40)}` : `Column ${columnName(index)}`,
      valid: validCount(data, index),
      samples: filled.slice(0, 2).map(maskCell),
    });
  }
  return columns;
}

/** Pasted numbers: one per line, or separated by commas or semicolons. Blank entries are dropped. */
export function splitPasted(text: string): string[] {
  return text
    .split(/[\r\n,;]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

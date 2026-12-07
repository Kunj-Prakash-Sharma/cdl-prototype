// PURE helpers for the callback download. No database, no clock. The generic CSV and date helpers live in src/lib/csv.ts
// (shared with the institution codes download, D105); this file adds the phone formats. Excel shows a long number such
// as a phone as 9.19877E+11, so the sheet gets a spaced form.
export { csvCell, dateIst, dateTimeIst, toCsv } from "@/lib/csv";

/**
 * Phone for the spreadsheet: starts with a digit and has spaces ("91 98765 43210"), so Excel keeps it as text it will not
 * shorten, and nothing starts with "+". Anything that is not +91 and ten digits is returned unchanged.
 */
export function phoneForSheet(e164: string): string {
  const match = /^\+91(\d{5})(\d{5})$/.exec(e164);
  return match ? `91 ${match[1]} ${match[2]}` : e164;
}

/** Phone for the screen: "+91 98765 43210". */
export function phoneForScreen(e164: string): string {
  const match = /^\+91(\d{5})(\d{5})$/.exec(e164);
  return match ? `+91 ${match[1]} ${match[2]}` : e164;
}

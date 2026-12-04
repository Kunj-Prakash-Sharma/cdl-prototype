// PURE CSV helpers for admin downloads the team opens in Excel (callbacks, institution codes). No database, no clock.
// Two Excel habits are handled: a cell that starts with = + - @ (or a tab or return) can run as a formula, and without a
// byte order mark Excel reads Indian-script text as garbage. Values may be typed by users: they are treated as untrusted.

const FORMULA_START = /^[=+\-@\t\r]/;

/** One CSV cell: a cell that could run as a formula gets a leading single quote, then quotes are added where needed. */
export function csvCell(value: string): string {
  const safe = FORMULA_START.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** UTF-8 byte order mark: without it Excel reads Hindi and other Indian-script names as garbage. */
const BOM = String.fromCharCode(0xfeff);

export function toCsv(headers: readonly string[], rows: readonly (readonly string[])[]): string {
  const lines = [headers, ...rows].map((row) => row.map(csvCell).join(","));
  return BOM + lines.join("\r\n") + "\r\n";
}

/** "2026-11-05 15:30" in Indian time, which Excel reads as a date and which sorts as text too. */
export function dateTimeIst(date: Date): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(date)
      .map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

export function dateIst(date: Date): string {
  return dateTimeIst(date).slice(0, 10);
}

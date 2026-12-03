// PURE CSV helpers for admin downloads the team opens in Excel (callbacks, institution codes), and the reader for an
// uploaded phone list (D103, runs in the admin's browser). No database, no clock, no Node APIs.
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

const DELIMITERS = [",", ";", "\t"] as const;

/** The delimiter used most in the first line, outside quotes (Excel in some locales saves `;`; a TSV uses tabs). */
function sniffDelimiter(text: string): string {
  const counts = new Map<string, number>(DELIMITERS.map((d) => [d, 0]));
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === "\n" || ch === "\r")) break;
    else if (!quoted && counts.has(ch)) counts.set(ch, counts.get(ch)! + 1);
  }
  let best: string = ",";
  for (const d of DELIMITERS) if (counts.get(d)! > counts.get(best)!) best = d;
  return best;
}

/**
 * A CSV file's text → rows of cells (D103: an institution's phone list, read in the admin's browser). Handles a byte
 * order mark, CRLF / LF / CR line ends, quoted cells with `""` escapes and line breaks inside quotes, and a `,` `;` or
 * tab delimiter sniffed from the first line. A trailing line break does not make an extra row.
 */
export function parseCsv(text: string): string[][] {
  const input = text.startsWith(BOM) ? text.slice(1) : text;
  const delimiter = sniffDelimiter(input);
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let i = 0;
  const endCell = () => {
    row.push(cell);
    cell = "";
  };
  const endRow = () => {
    endCell();
    rows.push(row);
    row = [];
  };
  while (i < input.length) {
    const ch = input[i]!;
    if (quoted) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          cell += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else {
        cell += ch;
      }
      i++;
      continue;
    }
    if (ch === '"' && cell === "") quoted = true;
    else if (ch === delimiter) endCell();
    else if (ch === "\r") {
      endRow();
      if (input[i + 1] === "\n") i++;
    } else if (ch === "\n") endRow();
    else cell += ch;
    i++;
  }
  if (cell !== "" || row.length > 0) endRow();
  return rows;
}

// The code from a slip's QR link (D101), kept for this tab only so the checkout can fill its code box. It is a
// convenience: storage can be missing or blocked (private mode), so every access is guarded and nothing depends on it.
// The code is never applied for the student: they still tap Apply (D84).

const KEY = "checkout-code";
const SHAPE = /^[A-Za-z0-9-]{4,24}$/;

/** The `code` URL parameter, uppercased, when it looks like a code; else null (never stored). */
export function codeFromSearch(search: string): string | null {
  const raw = new URLSearchParams(search).get("code")?.trim() ?? "";
  return SHAPE.test(raw) ? raw.toUpperCase() : null;
}

export function saveOfferCode(code: string): void {
  try {
    window.sessionStorage.setItem(KEY, code);
  } catch {
    // storage blocked: the student types the code instead
  }
}

export function savedOfferCode(): string | null {
  try {
    const code = window.sessionStorage.getItem(KEY);
    return code && SHAPE.test(code) ? code : null;
  } catch {
    return null;
  }
}

export function clearOfferCode(): void {
  try {
    window.sessionStorage.removeItem(KEY);
  } catch {
    // nothing to clear
  }
}

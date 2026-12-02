"use client";

import { Printer } from "lucide-react";

/** Opens the browser's print window, where "Save as PDF" makes the slips file (D101). */
export function PrintButton() {
  return (
    <button
      type="button"
      onClick={() => window.print()}
      data-testid="slips-print"
      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-ink px-5 text-sm font-semibold text-white transition-colors hover:bg-brand-950"
    >
      <Printer className="size-4" aria-hidden /> Print or save as PDF
    </button>
  );
}

"use client";

import { useEffect, useState } from "react";
import { Tag, X } from "lucide-react";
import { codeFromSearch, saveOfferCode } from "@/lib/offer-code-store";

/**
 * A slip's QR link opens the site with `?code=` (D101). The code is kept for this tab (the checkout fills its code box
 * with it), taken out of the address bar, and the student is told what to do next. Nothing is applied for them.
 */
export function OfferCodeCatcher() {
  const [code, setCode] = useState<string | null>(null);

  useEffect(() => {
    const caught = codeFromSearch(window.location.search);
    if (!caught) return;
    saveOfferCode(caught);
    const url = new URL(window.location.href);
    url.searchParams.delete("code");
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    // Shown after the first paint: the server page cannot know the code (it stays out of the cached HTML).
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reads the browser's own URL once, on arrival
    setCode(caught);
  }, []);

  if (!code) return null;
  return (
    <div className="px-4 pt-4 sm:px-6" data-testid="offer-code-saved">
      <div
        role="status"
        className="mx-auto flex max-w-3xl items-start gap-3 rounded-2xl border-[1.5px] border-dashed border-success/40 bg-success-50 py-2.5 pr-2 pl-4"
      >
        <Tag className="mt-0.5 size-4 shrink-0 text-success" aria-hidden />
        <p className="min-w-0 flex-1 text-sm leading-snug text-body">
          Code <strong className="font-mono tracking-wide break-all text-ink">{code}</strong> is ready. Choose your
          course, tap Buy, then tap <strong className="text-ink">Apply</strong>.
        </p>
        <button
          type="button"
          onClick={() => setCode(null)}
          className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full text-muted hover:text-ink"
          aria-label="Hide this note"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>
    </div>
  );
}

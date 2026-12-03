"use client";

import Link from "next/link";
import { useState } from "react";
import { Search } from "lucide-react";
import { cn } from "@/lib/format";
import { maskLast4, normalizePhone } from "@/lib/phone";
import { findOfferCodesByPhoneAction } from "@/modules/commerce/actions";
import { discountLabel } from "@/modules/commerce/offers";
import type { OfferCodeLookup } from "@/modules/commerce/types";
import { failed, Note } from "./offer-actions";
import { card, CodeStateBadge } from "./offer-bits";

// The offers page's two searches (D101, D103). By institution name or code: a GET form, so the result has a link. By a
// student's mobile number: a POST (server action), so the number is never in a URL, the browser history or a request
// log. The GET form refuses a mobile number and points to the right box, so a number never slips into the URL.

const input =
  "h-11 min-w-0 flex-1 rounded-full border-[1.5px] border-line bg-white px-5 text-[15px] text-ink outline-none focus:border-brand-600 focus:shadow-focus";
const button =
  "inline-flex h-11 shrink-0 items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-ink ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-45";

export function OfferSearch({ q }: { q: string }) {
  const [mobileHint, setMobileHint] = useState(false);
  const [phone, setPhone] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [matches, setMatches] = useState<OfferCodeLookup[] | null>(null);

  async function findByPhone() {
    setError(null);
    setMatches(null);
    if (!normalizePhone(phone)) return setError("Enter a 10-digit Indian mobile number.");
    setPending(true);
    try {
      const result = await findOfferCodesByPhoneAction({ phone });
      if (result.ok) setMatches(result.matches);
      else setError(result.code === "invalid_input" ? "Enter a 10-digit Indian mobile number." : failed(result));
    } catch {
      setError("Could not search. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <form
        action="/admin/coupons/offers"
        method="get"
        role="search"
        className="flex flex-col gap-1.5"
        onSubmit={(e) => {
          const typed = new FormData(e.currentTarget).get("q");
          // A mobile number never goes into the URL: it belongs in the box below (sent by POST).
          if (typeof typed === "string" && normalizePhone(typed)) {
            e.preventDefault();
            setMobileHint(true);
          }
        }}
      >
        <div className="flex gap-2">
          <label htmlFor="offer-search" className="sr-only">
            Search by institution name or code
          </label>
          <input
            id="offer-search"
            name="q"
            defaultValue={q}
            maxLength={80}
            placeholder="Institution name or a code"
            onChange={() => setMobileHint(false)}
            className={input}
          />
          <button type="submit" className={button}>
            <Search className="size-4" aria-hidden /> Search
          </button>
        </div>
        {mobileHint && (
          <p role="alert" className="px-2 text-sm font-medium text-danger">
            That looks like a mobile number. Use &ldquo;Find a student&apos;s code by mobile number&rdquo; below.
          </p>
        )}
      </form>

      <form
        className="flex flex-col gap-1.5"
        onSubmit={(e) => {
          e.preventDefault();
          void findByPhone();
        }}
      >
        <label htmlFor="offer-phone-search" className="px-2 text-sm font-semibold text-slate-700">
          Find a student&apos;s code by mobile number
        </label>
        <div className="flex gap-2">
          <input
            id="offer-phone-search"
            type="tel"
            inputMode="tel"
            autoComplete="off"
            maxLength={20}
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder="10-digit mobile number"
            className={input}
          />
          <button type="submit" disabled={pending || !phone.trim()} className={button}>
            <Search className="size-4" aria-hidden /> {pending ? "Finding…" : "Find"}
          </button>
        </div>
        <Note text={error} error />
      </form>

      {matches && (
        <section
          data-testid="phone-match"
          aria-label="Codes for this mobile number"
          className={cn(card, "flex flex-col gap-3 p-4 sm:p-5")}
        >
          <p className="text-[11px] font-bold tracking-wider text-slate-500 uppercase">
            {matches.length === 0
              ? "No codes for this number"
              : `${matches.length} ${matches.length === 1 ? "code" : "codes"} for this number`}
          </p>
          {matches.length > 0 && (
            <ul className="divide-y divide-slate-100">
              {matches.map((m) => (
                <li key={m.code.id} data-testid="phone-match-row" className="flex flex-col gap-1 py-2.5">
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-mono text-lg font-bold break-all text-ink">{m.code.code}</span>
                    <CodeStateBadge state={m.code.state} />
                    {m.code.phoneLast4 && (
                      <span className="font-mono text-xs text-slate-600">{maskLast4(m.code.phoneLast4)}</span>
                    )}
                  </div>
                  <p className="text-sm text-slate-700">
                    <Link
                      href={`/admin/coupons/offers/${m.offer.id}`}
                      className="font-semibold text-brand-700 underline underline-offset-4"
                    >
                      {m.offer.institutionName}
                    </Link>{" "}
                    ({discountLabel(m.offer.discount)}, batch {m.code.batch})
                  </p>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}

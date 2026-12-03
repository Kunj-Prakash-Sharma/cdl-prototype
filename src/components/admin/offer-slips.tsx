import { brand } from "@/config/brand";
import { QrCode } from "@/components/ui/qr-code";
import { formatIstDay } from "@/modules/commerce/offers";
import type { OfferSlip, OfferView } from "@/modules/commerce/service";
import { offerFacts } from "./offer-bits";
import { PrintButton } from "./print-button";

// Printable slips for an institution offer (D101, E15-S2): A4, 10 slips a page (2 × 5), dashed cut lines. The admin
// prints them, or saves them as a PDF from the print window. In print, only the sheets show (the admin shell hides).
// A code from a phone list (D103) says which number it is for, by its last 4 digits only.

const PER_PAGE = 10;

function chunk<T>(items: T[], size: number): T[][] {
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += size) pages.push(items.slice(i, i + size));
  return pages;
}

function Slip({ offer, slip, site }: { offer: OfferView; slip: OfferSlip; site: string }) {
  const facts = offerFacts(offer);
  const lastDay = formatIstDay(new Date(new Date(offer.endsAt).getTime() - 1));
  return (
    <div
      data-testid="slip"
      className="flex h-[55mm] break-inside-avoid gap-[3mm] overflow-hidden border border-dashed border-slate-400 p-[4mm]"
    >
      <div className="flex min-w-0 flex-1 flex-col">
        <p className="truncate text-[9pt] font-bold text-ink">{offer.institutionName}</p>
        <p className="text-[12pt] leading-tight font-extrabold text-brand-700">
          {offer.discount.kind === "free" ? "Free course" : facts.discount}
        </p>
        <p className="line-clamp-2 text-[7.5pt] leading-snug text-slate-700">
          On {facts.products}. Use by {lastDay}.
        </p>
        <p className="mt-[1.5mm] font-mono text-[13pt] font-bold tracking-wide text-ink">{slip.code}</p>
        {slip.phoneLast4 && (
          <p data-testid="slip-mobile" className="text-[7.5pt] font-semibold text-slate-700">
            For mobile ending {slip.phoneLast4}
          </p>
        )}
        <ol className="mt-auto list-decimal space-y-[0.3mm] pl-[3.5mm] text-[6.5pt] leading-snug text-slate-700">
          <li>Scan the QR code, or go to {site}/learn.</li>
          <li>Choose your course and tap Buy. Your code is filled in.</li>
          <li>
            {slip.phoneLast4
              ? `Tap Apply, then log in with the mobile number ending ${slip.phoneLast4}.`
              : "Tap Apply, then log in with your mobile number."}
          </li>
        </ol>
      </div>
      <div className="flex w-[27mm] shrink-0 flex-col items-center justify-center gap-[1mm]">
        <QrCode value={slip.url} label={`QR code for ${slip.code}`} className="size-[27mm]" />
        <p className="text-center text-[6pt] text-slate-600">{brand.name} · one use only</p>
      </div>
    </div>
  );
}

export function OfferSlips({
  offer,
  slips,
  batch,
  site,
}: {
  offer: OfferView;
  slips: OfferSlip[];
  batch: number | null;
  /** The site's address as students type it, e.g. "temple.example.com". */
  site: string;
}) {
  const pages = chunk(slips, PER_PAGE);
  return (
    <div className="mx-auto flex max-w-[210mm] flex-col gap-6 print:max-w-none print:gap-0">
      {/* Static print rules for these sheets only: A4 with a small margin. */}
      <style>{"@page { size: A4; margin: 8mm; }"}</style>
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-ink">Slips for {offer.institutionName}</h1>
          <p className="text-sm text-slate-600" data-testid="slips-count">
            {slips.length.toLocaleString("en-IN")} {slips.length === 1 ? "slip" : "slips"}
            {batch ? ` from batch ${batch}` : ""} on {pages.length} {pages.length === 1 ? "page" : "pages"}. Used and
            cancelled codes are left out.
          </p>
        </div>
        <PrintButton />
      </div>
      {slips.length === 0 ? (
        <p className="rounded-3xl bg-white p-8 text-center text-slate-600 shadow-soft">No usable codes to print.</p>
      ) : (
        pages.map((page, i) => (
          <section
            key={i}
            aria-label={`Page ${i + 1}`}
            className="grid grid-cols-2 bg-white shadow-soft print:break-after-page print:shadow-none"
          >
            {page.map((slip) => (
              <Slip key={slip.code} offer={offer} slip={slip} site={site} />
            ))}
          </section>
        ))
      )}
    </div>
  );
}

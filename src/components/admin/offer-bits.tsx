import { cn } from "@/lib/format";
import { dateRangeText, discountLabel, productsText } from "@/modules/commerce/offers";
import type { CodeState, OfferState, OfferView } from "@/modules/commerce/service";

// Small server-rendered pieces shared by the offers list and an offer's page (D101).

export const card = "rounded-3xl bg-white shadow-soft ring-1 ring-slate-200/80";

const OFFER_STATE: Record<OfferState, { label: string; className: string }> = {
  active: { label: "Active", className: "bg-success-50 text-success" },
  paused: { label: "Paused", className: "bg-sun-100 text-sun-700" },
  scheduled: { label: "Scheduled", className: "bg-brand-50 text-brand-700" },
  expired: { label: "Expired", className: "bg-slate-100 text-slate-700" },
  all_used: { label: "All used", className: "bg-slate-100 text-slate-700" },
};

const CODE_STATE: Record<CodeState, { label: string; className: string }> = {
  unused: { label: "Unused", className: "bg-success-50 text-success" },
  reserved: { label: "Reserved", className: "bg-sun-100 text-sun-700" },
  used: { label: "Used", className: "bg-brand-50 text-brand-700" },
  cancelled: { label: "Cancelled", className: "bg-slate-100 text-slate-700" },
};

const pill = "inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold";

export function OfferStateBadge({ state }: { state: OfferState }) {
  const s = OFFER_STATE[state];
  return (
    <span data-testid="offer-state" className={cn(pill, s.className)}>
      {s.label}
    </span>
  );
}

export function CodeStateBadge({ state }: { state: CodeState }) {
  const s = CODE_STATE[state];
  return (
    <span data-testid="code-state" className={cn(pill, s.className)}>
      {s.label}
    </span>
  );
}

export function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[11px] font-bold tracking-wider text-slate-500 uppercase">{label}</dt>
      <dd className="mt-0.5 text-sm font-semibold break-words text-ink">{children}</dd>
    </div>
  );
}

/** "40% off · 3 courses · from 1 Dec to 15 Dec 2026". */
export function offerFacts(offer: OfferView) {
  return {
    discount: discountLabel(offer.discount),
    products: productsText(offer.products),
    dates: dateRangeText(new Date(offer.startsAt), new Date(offer.endsAt)),
  };
}

export const formatWhen = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });

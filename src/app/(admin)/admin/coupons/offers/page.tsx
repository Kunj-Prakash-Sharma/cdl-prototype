import type { Metadata } from "next";
import { Suspense } from "react";
import { OffersView } from "@/components/admin/offers-view";
import { requireAdmin } from "@/modules/auth/service";
import { listOffers, parseOfferListFilters } from "@/modules/commerce/service";

export const metadata: Metadata = { title: "Institution offers" };

// searchParams, the session and the database are request-time work, so they sit inside Suspense (Cache Components).
async function Offers({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireAdmin("/admin/coupons/offers");
  const filters = parseOfferListFilters(await searchParams);
  const result = await listOffers(session, filters);
  if (!result.ok) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-2xl font-bold text-ink">We could not open the offers</h1>
        <p className="mt-2 text-slate-600">Please refresh the page in a moment.</p>
      </div>
    );
  }
  return <OffersView view={result.view} filters={filters} />;
}

export default function OffersPage({ searchParams }: PageProps<"/admin/coupons/offers">) {
  return (
    <Suspense fallback={<div className="mx-auto h-96 max-w-6xl rounded-3xl bg-white shadow-soft" aria-busy="true" />}>
      <Offers searchParams={searchParams} />
    </Suspense>
  );
}

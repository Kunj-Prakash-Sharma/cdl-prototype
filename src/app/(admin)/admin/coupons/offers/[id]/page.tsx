import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { OfferDetailsView } from "@/components/admin/offer-details-view";
import { requireAdmin } from "@/modules/auth/service";
import { getOfferDetails, parseCodeListFilters } from "@/modules/commerce/service";

export const metadata: Metadata = { title: "Institution offer" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// params, searchParams, the session and the database are request-time work, so they sit inside Suspense.
async function Offer({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireAdmin("/admin/coupons/offers");
  const { id } = await params;
  if (!UUID.test(id)) notFound(); // never send a malformed id to Postgres
  const filters = parseCodeListFilters(await searchParams);
  const result = await getOfferDetails(session, id.toLowerCase(), filters);
  if (!result.ok) {
    if (result.code === "not_found") notFound();
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-2xl font-bold text-ink">We could not open this offer</h1>
        <p className="mt-2 text-slate-600">Please refresh the page in a moment.</p>
      </div>
    );
  }
  return <OfferDetailsView view={result.view} filters={filters} />;
}

export default function OfferPage({ params, searchParams }: PageProps<"/admin/coupons/offers/[id]">) {
  return (
    <Suspense fallback={<div className="mx-auto h-96 max-w-6xl rounded-3xl bg-white shadow-soft" aria-busy="true" />}>
      <Offer params={params} searchParams={searchParams} />
    </Suspense>
  );
}

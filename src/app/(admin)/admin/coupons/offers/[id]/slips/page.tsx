import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { OfferSlips } from "@/components/admin/offer-slips";
import { env } from "@/lib/env";
import { requireAdmin } from "@/modules/auth/service";
import { offerSlips, parseBatch } from "@/modules/commerce/service";

export const metadata: Metadata = { title: "Slips" };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The site's address as printed on the slips ("example.com"), from APP_URL.
const SITE = new URL(env.APP_URL).host;

async function Slips({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const session = await requireAdmin("/admin/coupons/offers");
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const batch = parseBatch((await searchParams).batch);
  const result = await offerSlips(session, id.toLowerCase(), batch);
  if (!result.ok) {
    if (result.code === "not_found") notFound();
    return <p className="py-16 text-center text-slate-600">We could not make the slips. Please refresh the page.</p>;
  }
  return <OfferSlips offer={result.offer} slips={result.slips} batch={batch} site={SITE} />;
}

export default function SlipsPage({ params, searchParams }: PageProps<"/admin/coupons/offers/[id]/slips">) {
  return (
    <Suspense fallback={<div className="mx-auto h-96 max-w-3xl rounded-3xl bg-white shadow-soft" aria-busy="true" />}>
      <Slips params={params} searchParams={searchParams} />
    </Suspense>
  );
}

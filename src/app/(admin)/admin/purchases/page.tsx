import type { Metadata } from "next";
import { Suspense } from "react";
import { PurchasesView } from "@/components/admin/purchases-view";
import { requireAdmin } from "@/modules/auth/service";
import { listOrdersForAdmin, parseOrderFilters } from "@/modules/commerce/service";

export const metadata: Metadata = { title: "Purchases" };

// searchParams, the session and the database are request-time work, so they sit inside Suspense (Cache Components).
async function Purchases({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireAdmin("/admin/purchases");
  const filters = parseOrderFilters(await searchParams);
  const result = await listOrdersForAdmin(session, filters);
  if (!result.ok) {
    return (
      <div className="mx-auto max-w-xl py-16 text-center">
        <h1 className="text-2xl font-bold text-ink">We could not open the purchases</h1>
        <p className="mt-2 text-slate-600">Please refresh the page in a moment.</p>
      </div>
    );
  }
  return <PurchasesView view={result.view} filters={filters} />;
}

export default function PurchasesPage({ searchParams }: PageProps<"/admin/purchases">) {
  return (
    <Suspense fallback={<div className="mx-auto h-96 max-w-6xl rounded-3xl bg-white shadow-soft" aria-busy="true" />}>
      <Purchases searchParams={searchParams} />
    </Suspense>
  );
}

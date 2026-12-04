import type { Metadata } from "next";
import { Suspense } from "react";
import { CouponsTabs } from "@/components/admin/coupons-tabs";
import { OfferBarForm } from "@/components/admin/offer-bar-form";
import { requireAdmin } from "@/modules/auth/service";
import { getOfferBarSettings } from "@/modules/commerce/service";

export const metadata: Metadata = { title: "Top bar" };

// The offer bar above every public page (D108). The session and the database are request-time work, so they sit inside
// Suspense (Cache Components). The layout checks the role too; the save action and the service check it again.
async function TopBar() {
  const session = await requireAdmin("/admin/coupons/bar");
  const result = await getOfferBarSettings(session);
  if (!result.ok) {
    return (
      <div className="py-16 text-center">
        <h2 className="text-2xl font-bold text-ink">We could not open the top bar</h2>
        <p className="mt-2 text-slate-600">Please refresh the page in a moment.</p>
      </div>
    );
  }
  return <OfferBarForm bar={result.bar} coupons={result.coupons} />;
}

export default function TopBarPage() {
  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <CouponsTabs current="bar" />
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">Top bar</h1>
        <p className="mt-2 text-slate-600">
          The strip above every page. It advertises one coupon: learners tap the code to copy it. It hides itself when
          the coupon is switched off, ends or is used up.
        </p>
      </div>
      <Suspense fallback={<div className="h-96 rounded-3xl bg-white shadow-soft" aria-busy="true" />}>
        <TopBar />
      </Suspense>
    </div>
  );
}

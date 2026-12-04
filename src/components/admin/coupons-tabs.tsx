import Link from "next/link";
import { cn } from "@/lib/format";

// The two parts of the admin coupons section: shared coupons and institution offers (D105).
const TABS = [
  { key: "coupons", label: "Coupons", href: "/admin/coupons" },
  { key: "offers", label: "Institution offers", href: "/admin/coupons/offers" },
] as const;

export function CouponsTabs({ current }: { current: (typeof TABS)[number]["key"] }) {
  return (
    <nav aria-label="Coupons section" className="flex flex-wrap gap-2">
      {TABS.map((tab) => (
        <Link
          key={tab.key}
          href={tab.href}
          aria-current={tab.key === current ? "page" : undefined}
          className={cn(
            "inline-flex h-11 items-center rounded-full px-5 text-sm font-semibold transition-colors",
            tab.key === current
              ? "bg-ink text-white"
              : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 hover:text-ink",
          )}
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

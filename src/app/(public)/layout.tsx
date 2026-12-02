import { OfferCodeCatcher } from "@/components/learn/offer-code-catcher";
import { SiteShell } from "@/components/site/site-shell";

export default function PublicLayout({ children }: { children: React.ReactNode }) {
  return (
    <SiteShell>
      {/* A slip's QR link lands here with ?code= (D101): keep it for the checkout. */}
      <OfferCodeCatcher />
      {children}
    </SiteShell>
  );
}

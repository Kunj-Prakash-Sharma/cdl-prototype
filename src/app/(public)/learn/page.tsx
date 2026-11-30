import type { Metadata } from "next";
import { Suspense } from "react";
import { CourseCatalog } from "@/components/learn/course-catalog";
import { env } from "@/lib/env";
import { getSession } from "@/modules/auth/service";
import { ownedCourseSlugs } from "@/modules/commerce/service";

// The bot-check site key for the checkout's OTP step (public; the test key outside production, as on /login).
const SITE_KEY = env.TURNSTILE_SITE_KEY ?? "1x00000000000000000000BB";

export const metadata: Metadata = {
  title: "Level 1 · Self-paced learning",
  description: "Career-focused, self-paced video courses with free previews.",
};

// The session and entitlements are request-time data, so they sit inside Suspense (Cache Components). The fallback is
// the same catalog with nothing marked owned yet, so the public page stays cacheable around this island.
async function CatalogWithOwnership() {
  const session = await getSession();
  const owned = session ? await ownedCourseSlugs(session.userId) : [];
  return <CourseCatalog ownedSlugs={owned} siteKey={SITE_KEY} />;
}

export default function LearnPage() {
  return (
    <Suspense fallback={<CourseCatalog ownedSlugs={null} siteKey={SITE_KEY} />}>
      <CatalogWithOwnership />
    </Suspense>
  );
}

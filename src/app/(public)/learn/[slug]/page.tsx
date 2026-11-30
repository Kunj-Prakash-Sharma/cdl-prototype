import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { CourseExperience } from "@/components/learn/course-experience";
import { sampleOffer } from "@/content/samples";
import { env } from "@/lib/env";
import { getSession } from "@/modules/auth/service";
import { COURSES, getCourse } from "@/modules/catalog/courses";
import { bundlesForCourse } from "@/modules/catalog/service";
import { hasAccess, offerFor } from "@/modules/commerce/service";

// Everything on this page depends on the slug, so the shared App Shell (Partial Prefetching) would be an empty
// skeleton. Let navigation wait for the course instead; reading params outside Suspense also keeps notFound() a real 404.
export const instant = false;

export function generateStaticParams() {
  return COURSES.map((c) => ({ slug: c.slug }));
}

export async function generateMetadata({ params }: PageProps<"/learn/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const course = getCourse(slug);
  return { title: course?.title ?? "Course", description: course?.tagline };
}

// The bot-check site key for the checkout's OTP step (public; the test key outside production, as on /login).
const SITE_KEY = env.TURNSTILE_SITE_KEY ?? "1x00000000000000000000BB";

// Ownership is request-time data (session + entitlements), read inside Suspense (Cache Components). The fallback is the
// same page with `owned={null}`: no price or progress until it is known, so nobody sees the wrong state. The "with code"
// price is read here too: it needs the coupon table, and it shows only when the advertised code really works.
async function CourseWithOwnership({ slug }: { slug: string }) {
  await connection(); // request time only: the offer check reads the clock (coupon end date)
  // The offer does not depend on the learner, so it is read alongside the ownership check and dropped if owned.
  const [owned, maybeOffer] = await Promise.all([
    getSession().then((session) => (session ? hasAccess(session.userId, slug) : false)),
    offerFor("course", slug, sampleOffer?.code),
  ]);
  const offer = owned ? null : maybeOffer;
  return (
    <CourseExperience slug={slug} owned={owned} offer={offer} bundles={bundlesForCourse(slug)} siteKey={SITE_KEY} />
  );
}

export default async function CoursePage({ params }: PageProps<"/learn/[slug]">) {
  const { slug } = await params;
  if (!getCourse(slug)) notFound();
  return (
    <Suspense
      fallback={<CourseExperience slug={slug} owned={null} bundles={bundlesForCourse(slug)} siteKey={SITE_KEY} />}
    >
      <CourseWithOwnership slug={slug} />
    </Suspense>
  );
}

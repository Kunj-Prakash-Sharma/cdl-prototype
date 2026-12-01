import { Suspense } from "react";
import type { Metadata } from "next";
import { CourseExperience } from "@/components/learn/course-experience";
import { RealCourse, RealCourseSkeleton } from "@/components/learn/real-course";
import { COURSES } from "@/modules/catalog/courses";
import { sampleSummaryFor } from "@/modules/catalog/course-summary";
import { getCourseSummary } from "@/modules/catalog/service";

// Only the sample courses are built ahead of time. A real course is a database row (D98), so its page is made on the
// first request for its slug.
export function generateStaticParams() {
  return COURSES.map((c) => ({ slug: c.slug }));
}

export async function generateMetadata({ params }: PageProps<"/learn/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const course = await getCourseSummary(slug);
  // A draft's name must not leak into the page title of a page that is not found for visitors.
  if (!course || course.state !== "published") return { title: "Course" };
  return { title: course.title, description: course.tagline };
}

export default async function CoursePage({ params }: PageProps<"/learn/[slug]">) {
  const { slug } = await params;
  // A sample course is static data: no database call, and it keeps the demo experience.
  if (sampleSummaryFor(slug)) return <CourseExperience slug={slug} />;
  // Anything else is a real course (or nothing): it reads the database at request time, so inside Suspense. RealCourse
  // answers "not found" for an unknown slug and for a course that is not published (admins excepted).
  return (
    <Suspense fallback={<RealCourseSkeleton />}>
      <RealCourse slug={slug} />
    </Suspense>
  );
}

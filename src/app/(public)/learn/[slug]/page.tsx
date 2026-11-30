import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CourseExperience } from "@/components/learn/course-experience";
import { RealCourse, RealCourseSkeleton } from "@/components/learn/real-course";
import { COURSES, getCourse, isRealCourse } from "@/modules/catalog/courses";

export function generateStaticParams() {
  return COURSES.map((c) => ({ slug: c.slug }));
}

export async function generateMetadata({ params }: PageProps<"/learn/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const course = getCourse(slug);
  return { title: course?.title ?? "Course", description: course?.tagline };
}

export default async function CoursePage({ params }: PageProps<"/learn/[slug]">) {
  const { slug } = await params;
  const course = getCourse(slug);
  if (!course) notFound();
  // A real course reads lessons, access and progress on the server (request-time, so inside Suspense). Sample courses
  // keep the demo experience.
  if (isRealCourse(course)) {
    return (
      <Suspense fallback={<RealCourseSkeleton />}>
        <RealCourse slug={slug} />
      </Suspense>
    );
  }
  return <CourseExperience slug={slug} />;
}

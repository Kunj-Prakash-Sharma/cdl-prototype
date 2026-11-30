import type { Metadata } from "next";
import { Suspense } from "react";
import { CoursesView, type CourseSummary } from "@/components/admin/courses-view";
import { requireAdmin } from "@/modules/auth/service";
import { COURSES, isRealCourse } from "@/modules/catalog/courses";
import { listLessons } from "@/modules/catalog/service";

export const metadata: Metadata = { title: "Courses" };

// The database is request-time work, so it sits inside Suspense (Cache Components).
async function Courses() {
  await requireAdmin("/admin/courses");
  const courses: CourseSummary[] = await Promise.all(
    COURSES.filter(isRealCourse).map(async (c) => {
      const lessons = await listLessons(c.slug, { includeDraft: true });
      return {
        slug: c.slug,
        title: c.title,
        lessons: lessons.length,
        published: lessons.filter((l) => l.published).length,
        withVideo: lessons.filter((l) => l.videoState === "ready").length,
      };
    }),
  );
  return <CoursesView courses={courses} />;
}

export default function CoursesPage() {
  return (
    <Suspense fallback={<div className="mx-auto h-96 max-w-6xl rounded-3xl bg-white shadow-soft" aria-busy="true" />}>
      <Courses />
    </Suspense>
  );
}

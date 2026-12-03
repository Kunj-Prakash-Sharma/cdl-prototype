import type { Metadata } from "next";
import { Suspense } from "react";
import { CoursesView, type CourseListItem } from "@/components/admin/courses-view";
import { requireAdmin } from "@/modules/auth/service";
import { getCourseAdminStats, listCourses, listLessons } from "@/modules/catalog/service";

export const metadata: Metadata = { title: "Courses" };

// The database is request-time work, so it sits inside Suspense (Cache Components).
async function Courses() {
  await requireAdmin("/admin/courses");
  const real = (await listCourses({ includeDrafts: true })).filter((c) => c.kind === "real");
  const stats = await getCourseAdminStats(real.map((c) => c.slug));
  const courses: CourseListItem[] = await Promise.all(
    real.map(async (c) => {
      const lessons = await listLessons(c.slug, { includeDraft: true });
      return {
        slug: c.slug,
        title: c.title,
        state: c.state,
        coverUrl: c.coverUrl,
        lessons: lessons.length,
        published: lessons.filter((l) => l.published).length,
        withVideo: lessons.filter((l) => l.videoState === "ready").length,
        trashedCount: stats.get(c.slug)?.trashedCount ?? 0,
        olderVideoCount: stats.get(c.slug)?.olderVideoCount ?? 0,
        soonestEraseOn: stats.get(c.slug)?.soonestEraseOn ?? null,
      };
    }),
  );
  return <CoursesView courses={courses} nowIso={new Date().toISOString()} />;
}

export default function CoursesPage() {
  return (
    <Suspense fallback={<div className="mx-auto h-96 max-w-6xl rounded-3xl bg-white shadow-soft" aria-busy="true" />}>
      <Courses />
    </Suspense>
  );
}

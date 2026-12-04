import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CourseLessonsView } from "@/components/admin/course-lessons-view";
import { requireAdmin } from "@/modules/auth/service";
import {
  getCourseContent,
  getCourseSummary,
  getSkillVocabulary,
  listCourseResources,
  listLessons,
  listTrash,
} from "@/modules/catalog/service";

export const metadata: Metadata = { title: "Course lessons" };

// The route param and the database are request-time work, so they sit inside Suspense (Cache Components).
async function Lessons({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  await requireAdmin(`/admin/courses/${slug}`);
  const course = await getCourseSummary(slug);
  if (!course || course.kind !== "real") notFound(); // drafts are managed here too
  const [lessons, vocabulary, resources, trashed, content] = await Promise.all([
    listLessons(slug, { includeDraft: true, admin: true }),
    getSkillVocabulary(slug),
    listCourseResources(slug),
    listTrash(slug),
    getCourseContent(slug),
  ]);
  if (!content) notFound();
  return (
    <CourseLessonsView
      course={course}
      lessons={lessons}
      vocabulary={vocabulary}
      resources={resources}
      trashed={trashed}
      content={content}
      nowIso={new Date().toISOString()}
    />
  );
}

export default function CourseLessonsPage({ params }: PageProps<"/admin/courses/[slug]">) {
  return (
    <Suspense fallback={<div className="mx-auto h-96 max-w-4xl rounded-3xl bg-white shadow-soft" aria-busy="true" />}>
      <Lessons params={params} />
    </Suspense>
  );
}

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import type { VocabularyEntry } from "@/modules/catalog/skills";
import type {
  CourseContentView,
  CourseSummary,
  LessonView,
  ResourceView,
  TrashedLessonView,
} from "@/modules/catalog/types";
import { AdminTabs } from "./admin-tabs";
import { CourseControls } from "./course-controls";
import { CoverControl } from "./cover-control";
import { CourseTextButton } from "./course-text-button";
import { AddLessonButton, LessonCard } from "./lesson-controls";
import { TrashView } from "./trash-view";

// One course's lessons for the admin (docs/specs/video.md): drafts included, in order. The interactive parts are
// client components that reload this page's data after every change.

export function CourseLessonsView({
  course,
  lessons,
  vocabulary,
  resources,
  trashed,
  content,
}: {
  course: CourseSummary;
  lessons: LessonView[];
  vocabulary: VocabularyEntry[];
  resources: ResourceView[];
  trashed: TrashedLessonView[];
  content: CourseContentView;
}) {
  const { slug, title } = course;
  const published = lessons.filter((l) => l.published).length;
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6">
      <div>
        <Link
          href="/admin/courses"
          className="inline-flex min-h-11 items-center gap-2 text-sm font-semibold text-brand-700 hover:underline"
        >
          <ArrowLeft className="size-4" aria-hidden /> All courses
        </Link>
        <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl" data-testid="admin-course-title">
          {title}
        </h1>
        <p className="mt-2 text-slate-600">
          {lessons.length} lessons · {published} published. A lesson can be published only when its video is ready.
        </p>
      </div>
      <CourseControls course={course} />
      <CoverControl course={course} />
      <CourseTextButton courseSlug={slug} content={content} />
      <AdminTabs
        label="Course content"
        tabs={[
          {
            id: "lessons",
            label: "Lessons",
            panel: (
              <div className="flex flex-col gap-6">
                <ol className="flex flex-col gap-4" aria-label="Lessons">
                  {lessons.map((lesson, i) => (
                    <LessonCard
                      key={lesson.id}
                      lesson={lesson}
                      isFirst={i === 0}
                      isLast={i === lessons.length - 1}
                      vocabulary={vocabulary}
                      resources={resources.filter((r) => r.lessonId === lesson.id)}
                    />
                  ))}
                </ol>
                {lessons.length === 0 && <p className="text-slate-600">No lessons yet. Add the first one.</p>}
                <AddLessonButton courseSlug={slug} vocabulary={vocabulary} />
              </div>
            ),
          },
          { id: "trash", label: "Trash", count: trashed.length, panel: <TrashView lessons={trashed} /> },
        ]}
      />
    </div>
  );
}

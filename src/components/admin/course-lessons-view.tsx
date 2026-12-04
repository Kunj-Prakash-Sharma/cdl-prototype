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
import { CourseControls } from "./course-controls";
import { CoursePanels } from "./course-panels";
import { CoverButton } from "./cover-control";
import { CourseTextButton } from "./course-text-button";
import { AddLessonButton } from "./lesson-controls";

// One course's page for the admin (docs/specs/admin-redesign.md): header with the counts, a compact settings row, then
// the Lessons workbench and the Trash tab. The interactive parts are client components that reload this page's data
// after every change.

export function CourseLessonsView({
  course,
  lessons,
  vocabulary,
  resources,
  trashed,
  content,
  nowIso,
}: {
  course: CourseSummary;
  lessons: LessonView[];
  vocabulary: VocabularyEntry[];
  resources: ResourceView[];
  trashed: TrashedLessonView[];
  content: CourseContentView;
  /** Taken once on the server, so "erased in N days" reads the same on the server and in the browser. */
  nowIso: string;
}) {
  const { slug, title } = course;
  const published = lessons.filter((l) => l.published).length;
  const drafts = lessons.length - published;
  // One accent word in the heading: the last one ("Interview <Modules>").
  const at = title.lastIndexOf(" ");
  const lead = at < 0 ? "" : title.slice(0, at + 1);
  const accent = at < 0 ? title : title.slice(at + 1);
  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-5">
      <div className="flex flex-col gap-3">
        <Link
          href="/admin/courses"
          className="inline-flex min-h-11 w-fit items-center gap-2 text-sm font-semibold text-brand-700 hover:underline"
        >
          <ArrowLeft className="size-4" aria-hidden /> All courses
        </Link>
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
          <div className="min-w-0">
            <h1
              className="font-display text-3xl font-medium tracking-tight break-words text-ink sm:text-4xl"
              data-testid="admin-course-title"
            >
              {lead}
              <span className="text-brand-600">{accent}</span>
            </h1>
            <p className="mt-1 text-muted" data-testid="admin-course-counts">
              {lessons.length} {lessons.length === 1 ? "lesson" : "lessons"} · {published} published · {drafts}{" "}
              {drafts === 1 ? "draft" : "drafts"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <CourseTextButton courseSlug={slug} content={content} />
            <AddLessonButton courseSlug={slug} vocabulary={vocabulary} />
          </div>
        </div>
      </div>

      <section aria-label="Course settings" className="rounded-[20px] bg-white p-4 shadow-soft ring-1 ring-line sm:p-5">
        <CourseControls course={course} extra={<CoverButton course={course} />} />
      </section>

      <CoursePanels
        course={course}
        lessons={lessons}
        vocabulary={vocabulary}
        resources={resources}
        trashed={trashed}
        nowIso={nowIso}
      />
    </div>
  );
}

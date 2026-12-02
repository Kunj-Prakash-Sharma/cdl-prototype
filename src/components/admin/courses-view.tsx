import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { AddCourseButton } from "./course-controls";
import { daysUntil, isSoon } from "./erase-days";

// The admin course list (video, docs/specs/video.md). Only real courses are managed here; the sample courses keep demo content.

export type CourseListItem = {
  slug: string;
  title: string;
  state: "draft" | "published";
  lessons: number;
  published: number;
  withVideo: number;
  coverUrl: string | null;
  trashedCount: number;
  olderVideoCount: number;
  /** The earliest day anything of this course is erased for good (ISO), or null. */
  soonestEraseOn: string | null;
};

const card = "rounded-3xl bg-white shadow-soft ring-1 ring-slate-200/80";

export function CoursesView({ courses, nowIso }: { courses: CourseListItem[]; nowIso: string }) {
  return (
    <div className="mx-auto flex max-w-6xl flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight text-ink sm:text-4xl">Courses</h1>
          <p className="mt-2 text-slate-600">Add a course, then its lessons and videos, and publish it.</p>
        </div>
        <AddCourseButton />
      </div>
      <ul className="grid gap-4 sm:grid-cols-2" aria-label="Courses" data-testid="admin-courses">
        {courses.map((c) => (
          <li key={c.slug}>
            <Link
              href={`/admin/courses/${c.slug}`}
              className={`${card} flex items-center justify-between gap-4 p-6 transition-shadow hover:shadow-lift focus-visible:outline-2 focus-visible:outline-brand-600`}
            >
              {c.coverUrl && (
                // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed storage link
                <img
                  src={c.coverUrl}
                  alt=""
                  className="aspect-video w-24 shrink-0 rounded-xl object-cover"
                  data-testid="admin-course-cover"
                />
              )}
              <span className="min-w-0 flex-1">
                <span className="block text-xl font-bold text-ink">{c.title}</span>
                {c.state === "draft" && (
                  <span className="mt-1 inline-block rounded-full bg-sun-100 px-2.5 py-0.5 text-xs font-bold text-sun-700">
                    Draft
                  </span>
                )}
                <span className="mt-1 block text-sm text-slate-600">
                  {c.lessons} lessons · {c.published} published · {c.withVideo} with video
                </span>
                {(c.trashedCount > 0 || c.olderVideoCount > 0) && (
                  <span
                    className={`mt-2 inline-block rounded-full px-2.5 py-0.5 text-xs font-bold ${
                      c.soonestEraseOn && isSoon(daysUntil(c.soonestEraseOn, nowIso))
                        ? "bg-sun-100 text-sun-700 ring-1 ring-sun-500"
                        : "bg-mist text-body"
                    }`}
                    data-testid="admin-course-erase"
                    data-soon={c.soonestEraseOn && isSoon(daysUntil(c.soonestEraseOn, nowIso)) ? "true" : "false"}
                  >
                    {[
                      c.trashedCount > 0 ? `Trash: ${c.trashedCount}` : null,
                      c.olderVideoCount > 0 ? `Older videos: ${c.olderVideoCount}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                )}
              </span>
              <ChevronRight className="size-5 shrink-0 text-slate-500" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      {courses.length === 0 && <p className="text-slate-600">No courses yet. Add the first one.</p>}
    </div>
  );
}

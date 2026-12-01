import { getSession } from "@/modules/auth/service";
import { notFound } from "next/navigation";
import {
  getCourseContent,
  getCourseSummary,
  listCourseResourcesForLearners,
  listLessons,
  listProgress,
} from "@/modules/catalog/service";
import { hasAccess } from "@/modules/commerce/service";
import { RealCourseExperience } from "./real-course-experience";

/**
 * Course page for a REAL course (docs/specs/video.md): published lessons, the learner's access and saved progress come
 * from the database. All of it is request-time work, so the page wraps this component in <Suspense>.
 * A course that is not published is not found for anyone but an admin (the "draft" strip and the "not available right
 * now" panel for a buyer are step 6 of docs/specs/add-course.md).
 * The course text comes from `getCourseContent` (the admin's text, or courses.ts until one is saved); the course object
 * itself holds an icon component, so only plain data is passed down.
 */
export async function RealCourse({ slug }: { slug: string }) {
  const [course, session] = await Promise.all([getCourseSummary(slug), getSession()]);
  if (!course || course.kind !== "real") notFound();
  if (course.state !== "published" && session?.role !== "admin") notFound();

  const [lessons, resources, content] = await Promise.all([
    listLessons(slug),
    listCourseResourcesForLearners(slug),
    getCourseContent(slug),
  ]);
  if (!content) notFound();
  const owned = session ? await hasAccess(session.userId, slug) : false;
  const progress = session ? await listProgress(session.userId, slug) : new Map();

  return (
    <RealCourseExperience
      course={{
        slug: course.slug,
        title: course.title,
        category: course.category,
        level: course.level,
        hours: course.hours,
        price: course.price,
        listPrice: course.listPrice,
      }}
      content={content}
      lessons={lessons}
      resources={resources}
      loggedIn={session !== null}
      owned={owned}
      progress={Object.fromEntries(progress)}
    />
  );
}

/** What shows while the lessons and access load (the static shell around it is already on screen). */
export function RealCourseSkeleton() {
  return (
    <div className="mx-auto max-w-295 px-4.5 py-10 sm:px-6" aria-busy="true" aria-label="Loading course">
      <div className="h-9 w-2/3 max-w-lg animate-pulse rounded-xl bg-mist motion-reduce:animate-none" />
      <div className="mt-6 aspect-video w-full animate-pulse rounded-[28px] bg-mist motion-reduce:animate-none" />
    </div>
  );
}

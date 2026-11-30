import { getSession } from "@/modules/auth/service";
import { getCourse } from "@/modules/catalog/courses";
import { listLessons, listProgress } from "@/modules/catalog/service";
import { hasAccess } from "@/modules/commerce/service";
import { RealCourseExperience } from "./real-course-experience";

/**
 * Course page for a REAL course (docs/specs/video.md): published lessons, the learner's access and saved progress come
 * from the database. All of it is request-time work, so the page wraps this component in <Suspense>.
 * The course text is static (courses.ts) and passed down as plain data (the course object itself holds an icon component).
 */
export async function RealCourse({ slug }: { slug: string }) {
  const course = getCourse(slug);
  if (!course) return null;

  const [lessons, session] = await Promise.all([listLessons(slug), getSession()]);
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
        description: course.description,
        outcomes: course.outcomes,
        skills: course.skills,
      }}
      lessons={lessons}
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

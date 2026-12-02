import type { Metadata } from "next";
import { Suspense } from "react";
import { UsersView, formatDate } from "@/components/admin/users-view";
import type { AccessItem, CourseOption } from "@/components/admin/course-access";
import { listUsersForAdmin, parseUserFilters } from "@/modules/auth/service";
import { listCourses } from "@/modules/catalog/service";
import { listAccess } from "@/modules/commerce/service";

export const metadata: Metadata = { title: "Users" };

// searchParams and the database are request-time work, so they sit inside Suspense (Cache Components).
async function Users({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const filters = parseUserFilters(await searchParams);
  const view = await listUsersForAdmin(filters);
  // Course access: this page joins the modules (commerce knows slugs, catalog knows titles; they never import each other).
  const [courses, accessLists] = await Promise.all([
    listCourses({ includeDrafts: true }),
    Promise.all(view.rows.map((row) => listAccess(row.id))),
  ]);
  const titles = new Map(courses.map((c) => [c.slug, c.title]));
  const access: Record<string, AccessItem[]> = {};
  view.rows.forEach((row, i) => {
    access[row.id] = (accessLists[i] ?? []).map((a) => ({
      courseSlug: a.courseSlug,
      title: titles.get(a.courseSlug) ?? a.courseSlug, // a course that no longer exists is still listed, by its slug
      source: a.source,
      grantedOn: formatDate(a.grantedAt),
    }));
  });
  const options: CourseOption[] = courses.map((c) => ({
    slug: c.slug,
    title: c.state === "draft" ? `${c.title} (draft)` : c.title,
  }));
  return <UsersView view={view} filters={filters} access={access} courses={options} />;
}

export default function UsersPage({ searchParams }: PageProps<"/admin/users">) {
  return (
    <Suspense fallback={<div className="mx-auto h-96 max-w-6xl rounded-3xl bg-white shadow-soft" aria-busy="true" />}>
      <Users searchParams={searchParams} />
    </Suspense>
  );
}

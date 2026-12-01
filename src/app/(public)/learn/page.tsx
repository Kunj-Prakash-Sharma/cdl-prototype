import type { Metadata } from "next";
import { Suspense } from "react";
import { CourseCatalog } from "@/components/learn/course-catalog";
import { listCourses } from "@/modules/catalog/service";

export const metadata: Metadata = {
  title: "Level 1 · Self-paced learning",
  description: "Career-focused, self-paced video courses with free previews.",
};

// The course list comes from the database (published real courses) plus the sample courses, so it is request-time work
// and sits inside Suspense (Cache Components).
async function Catalog() {
  return <CourseCatalog all={await listCourses()} />;
}

export default function LearnPage() {
  return (
    <Suspense fallback={<div className="mx-auto h-96 max-w-7xl animate-pulse rounded-3xl bg-mist" aria-busy="true" />}>
      <Catalog />
    </Suspense>
  );
}

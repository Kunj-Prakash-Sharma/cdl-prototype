// Seeds local/dev data. Never run against production. Safe to run twice: a course that already has lessons is skipped,
// an existing coupon is left as it is.
//
// Coupon (D84, sample content D92): the offer bar's code as a real coupon.
//
// Video (docs/specs/video.md, "Dev data"): one published lesson per SAMPLE course lesson (courses.ts), each with one ready
// FAKE video (the fake adapter plays public/sample/lecture.mp4), and every admin account gets access to every course,
// sample and real. Real courses (database rows, D98) get their lessons through the admin screens, not from this script.
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { parseEnv } from "@/lib/env-schema";

const env = parseEnv();
if (env.NODE_ENV === "production") {
  console.error("seed: refusing to run in production");
  process.exit(1);
}

async function main() {
  // Loaded after the production check, so a production run never opens a database connection.
  const { db } = await import("@/lib/db");
  const { authUser } = await import("@/modules/auth/schema");
  const { COURSES } = await import("@/modules/catalog/courses");
  const { courses: realCourses } = await import("@/modules/catalog/schema");
  const { seedLessonsFor } = await import("@/modules/catalog/seed-data");
  const { lessons, videos } = await import("@/modules/catalog/schema");
  const { entitlements } = await import("@/modules/commerce/schema");
  const { coupons } = await import("@/modules/commerce/schema");
  const { sampleOffer } = await import("@/content/samples");

  let createdLessons = 0;
  for (const course of COURSES) {
    const existing = await db
      .select({ id: lessons.id })
      .from(lessons)
      .where(eq(lessons.courseSlug, course.slug))
      .limit(1);
    if (existing.length > 0) continue;
    const now = new Date();
    await db.transaction(async (tx) => {
      for (const row of seedLessonsFor(course)) {
        const lessonId = randomUUID();
        const videoId = randomUUID();
        await tx.insert(lessons).values({
          id: lessonId,
          courseSlug: course.slug,
          title: row.title,
          position: row.position,
          isPreview: row.isPreview,
          currentVideoId: videoId,
          publishedAt: now,
        });
        await tx.insert(videos).values({
          id: videoId,
          lessonId,
          provider: "fake",
          providerRef: `videos/${videoId}`,
          state: "ready",
          declaredSizeBytes: 1_000_000,
          sizeBytes: 1_000_000,
          durationSec: row.durationSec,
          fastStart: true,
          readyAt: now,
        });
        createdLessons++;
      }
    });
  }

  const admins = await db.select({ id: authUser.id }).from(authUser).where(eq(authUser.role, "admin"));
  const courseSlugs = [
    ...COURSES.map((c) => c.slug),
    ...(await db.select({ slug: realCourses.slug }).from(realCourses)).map((c) => c.slug),
  ];
  for (const admin of admins) {
    for (const slug of courseSlugs) {
      // The partial unique index keeps one active row per user and course, so re-running adds nothing.
      await db
        .insert(entitlements)
        .values({ userId: admin.id, courseSlug: slug, source: "manual", grantedBy: admin.id })
        .onConflictDoNothing();
    }
  }
  // The offer bar's code as a real coupon (D84, sample content D92): 25% off any course or bundle until the end of
  // 15 Jan 2027, India time. Without it the course page shows no "with code" price.
  if (sampleOffer) {
    const added = await db
      .insert(coupons)
      .values({
        code: sampleOffer.code,
        kind: "percent",
        value: 25,
        endsAt: new Date("2027-01-15T18:30:00Z"),
      })
      .onConflictDoNothing()
      .returning({ code: coupons.code });
    console.log(
      added.length ? `seed: coupon ${sampleOffer.code} added` : `seed: coupon ${sampleOffer.code} already there`,
    );
  }
  console.log(`seed: ${createdLessons} lessons created, ${admins.length} admin account(s) have access to every course`);
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error("seed failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  },
);

// Dev tool: creates lessons for a course and uploads their MP4s through the real catalog service and video adapter
// (the same functions the admin screens call). Safe to run twice: a lesson that already has a live video is skipped.
//   npm run video:upload -- <manifest.json> <folder with <course-slug>/NN.mp4>
// The manifest maps each course slug to its lessons in order: { "<slug>": [{ "position": 1, "title": "...", "durationSec": 268, "description": "...", "skills": ["..."] }] }.
// A NEW lesson needs its description (20+ characters) and at least one skill (they are required, D97).
// Needs VIDEO_PROVIDER=s3 in .env. Never runs in production. The service is called directly (no login), like seed.ts.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { parseEnv } from "@/lib/env-schema";

const env = parseEnv();
if (env.NODE_ENV === "production") {
  console.error("video:upload refuses to run in production");
  process.exit(1);
}
if (env.VIDEO_PROVIDER !== "s3") {
  console.error(`Set VIDEO_PROVIDER=s3 in .env first (it is "${env.VIDEO_PROVIDER}")`);
  process.exit(1);
}

type Entry = { position: number; title: string; durationSec: number; description?: string; skills?: string[] };
const FREE_PREVIEWS = 2; // the first two lessons of a course are free previews (same rule as the sample courses)

async function main() {
  const [manifestPath, folder] = process.argv.slice(2);
  if (!manifestPath || !folder) throw new Error("usage: npm run video:upload -- <manifest.json> <videos folder>");
  const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as Record<string, Entry[]>;
  const catalog = await import("@/modules/catalog/service");
  let uploaded = 0;
  let skipped = 0;

  for (const [slug, entries] of Object.entries(manifest)) {
    console.log(`\n== ${slug} (${entries.length} lessons)`);
    for (const entry of [...entries].sort((a, b) => a.position - b.position)) {
      const tag = `${String(entry.position).padStart(2, "0")} ${entry.title}`;
      const existing = (await catalog.listLessons(slug, { includeDraft: true })).find((l) => l.title === entry.title);
      if (existing?.videoState === "ready" && existing.published) {
        console.log(`skip  ${tag} (already live)`);
        skipped++;
        continue;
      }

      let lessonId = existing?.id;
      if (!lessonId) {
        const created = await catalog.createLesson({
          courseSlug: slug,
          title: entry.title,
          description: entry.description ?? "",
          skills: entry.skills ?? [],
        });
        if (!created.ok) throw new Error(`createLesson failed for "${entry.title}": ${created.code}`);
        lessonId = created.lessonId;
      }

      const file = path.join(folder, slug, `${String(entry.position).padStart(2, "0")}.mp4`);
      const bytes = await readFile(file);
      const start = await catalog.startVideoUpload({ lessonId, sizeBytes: bytes.length });
      if (!start.ok) throw new Error(`startVideoUpload failed for "${entry.title}": ${start.code}`);

      const put = await fetch(start.uploadUrl, {
        method: "PUT",
        headers: { "Content-Type": "video/mp4" },
        body: bytes,
      });
      if (!put.ok) throw new Error(`S3 refused the upload of "${entry.title}": HTTP ${put.status}`);

      const done = await catalog.completeVideoUpload({ videoId: start.videoId, durationSec: entry.durationSec });
      if (!done.ok) throw new Error(`completeVideoUpload failed for "${entry.title}": ${done.code}`);

      if (entry.position <= FREE_PREVIEWS) await catalog.updateLesson({ lessonId, isPreview: true });
      const pub = await catalog.setPublished({ lessonId, published: true });
      if (!pub.ok) throw new Error(`setPublished failed for "${entry.title}": ${pub.code}`);

      console.log(
        `done  ${tag}  ${(bytes.length / 1048576).toFixed(0)} MB${entry.position <= FREE_PREVIEWS ? "  [free preview]" : ""}${done.fastStart ? "" : "  [WARNING: not fast-start]"}`,
      );
      uploaded++;
    }
  }
  console.log(`\n${uploaded} uploaded, ${skipped} skipped`);
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error("\nvideo:upload failed:", err instanceof Error ? err.message : err);
    process.exit(1);
  },
);

// Admin and listing logic for lessons and video uploads (docs/specs/video.md). The server action calls requireAdmin()
// before any admin function here; this file trusts that and checks inputs and rules only.
import { randomUUID } from "node:crypto";
import { video } from "@/integrations/video";
import { queue } from "@/integrations/queue";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";
import { getCourse } from "./courses";
import { courseSlugExists } from "./course-admin";
import { FILE_PURGE_DELAY_SEC, TRASH_RETENTION_SEC } from "./limits";
import { LESSON_PURGE_JOB, queueFilePurge, queueVideoPurge } from "./jobs";
import * as repo from "./repo";
import * as s from "./schemas";
import { buildVocabulary, normalizeSkills, type VocabularyEntry } from "./skills";
import type { CatalogResult, LessonView, TrashedLessonView, VideoHistoryEntry, VideoStateView } from "./types";

function toView(lesson: repo.LessonRow, videos: repo.VideoRow[]): LessonView {
  const mine = videos.filter((v) => v.lessonId === lesson.id); // newest first
  const current = mine.find((v) => v.id === lesson.currentVideoId);
  const shown = current ?? mine[0];
  const videoState: VideoStateView = current ? "ready" : (shown?.state ?? "none");
  return {
    id: lesson.id,
    courseSlug: lesson.courseSlug,
    title: lesson.title,
    position: lesson.position,
    isPreview: lesson.isPreview,
    published: lesson.publishedAt !== null,
    durationSec: current?.durationSec ?? null,
    videoState,
    fastStart: current?.fastStart ?? null,
    description: lesson.description,
    skills: lesson.skills,
    needsContent: lesson.description.trim() === "" || lesson.skills.length === 0,
  };
}

/** Published lessons only, unless the admin page asks for drafts too. Ordered by position. */
export async function listLessons(courseSlug: string, opts: { includeDraft?: boolean } = {}): Promise<LessonView[]> {
  const rows = await repo.listLessonRows(courseSlug, opts.includeDraft ?? false);
  const videos = await repo.listVideosForLessons(rows.map((r) => r.id));
  return rows.map((row) => toView(row, videos));
}

/** Cleans the skill list with the shared rules (1 to 8, trimmed, no case-insensitive duplicates). */
function cleanSkills(list: string[]): string[] | null {
  const res = normalizeSkills(list);
  return res.ok ? res.skills : null;
}

/** Adds a draft lesson at the end. A description and at least one skill are required (docs/specs/course-content.md). */
export async function createLesson(input: unknown): Promise<CatalogResult<{ lessonId: string }>> {
  const parsed = s.createLessonInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  const skills = cleanSkills(parsed.data.skills);
  if (!skills) return { ok: false, code: "invalid_input" };
  if (!(await courseSlugExists(parsed.data.courseSlug))) return { ok: false, code: "invalid_input" };
  const lessonId = await repo.insertLessonAtEnd(parsed.data.courseSlug, {
    title: parsed.data.title,
    description: parsed.data.description,
    skills,
    isPreview: parsed.data.isPreview ?? false,
  });
  return { ok: true, lessonId };
}

export async function updateLesson(input: unknown): Promise<CatalogResult> {
  const parsed = s.updateLessonInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  const { lessonId, title, description, skills: rawSkills, isPreview } = parsed.data;
  if (title === undefined && description === undefined && rawSkills === undefined && isPreview === undefined) {
    return { ok: false, code: "invalid_input" };
  }
  let skills: string[] | undefined;
  if (rawSkills !== undefined) {
    const cleaned = cleanSkills(rawSkills);
    if (!cleaned) return { ok: false, code: "invalid_input" };
    skills = cleaned;
  }
  const found = await repo.updateLessonFields(lessonId, {
    ...(title !== undefined && { title }),
    ...(description !== undefined && { description }),
    ...(skills !== undefined && { skills }),
    ...(isPreview !== undefined && { isPreview }),
  });
  return found ? { ok: true } : { ok: false, code: "not_found" };
}

export async function moveLesson(input: unknown): Promise<CatalogResult> {
  const parsed = s.moveLessonInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  const found = await repo.moveLessonInCourse(parsed.data.lessonId, parsed.data.direction);
  return found ? { ok: true } : { ok: false, code: "not_found" };
}

/**
 * Publishing needs a ready current video, a description and at least one skill. Unpublishing is always allowed (a
 * learner holding a URL keeps playing until it expires).
 */
export async function setPublished(input: unknown): Promise<CatalogResult> {
  const parsed = s.setPublishedInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  const { lessonId, published } = parsed.data;
  if (!published) {
    return (await repo.unpublishLesson(lessonId)) ? { ok: true } : { ok: false, code: "not_found" };
  }
  const outcome = await repo.publishLesson(lessonId, new Date());
  return outcome === "ok" ? { ok: true } : { ok: false, code: outcome };
}

// ----- Trash (docs/specs/course-content.md, section 5) -----

const iso = (d: Date) => d.toISOString();

/**
 * Remove a lesson: it disappears for learners at once and sits in Trash for 30 days (nothing is erased). A scheduled
 * job erases it on day 30; the job carries the removal time and does nothing if the lesson was restored meanwhile.
 */
export async function removeLesson(input: unknown): Promise<CatalogResult<{ eraseOn: string }>> {
  const parsed = s.lessonIdInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  const { lessonId } = parsed.data;
  const deletedAt = await repo.softDeleteLesson(lessonId, new Date());
  if (!deletedAt) return { ok: false, code: "not_found" };
  try {
    await queue.enqueue(
      LESSON_PURGE_JOB,
      { lessonId, deletedAtMs: deletedAt.getTime() },
      { delaySec: TRASH_RETENTION_SEC, singletonKey: `purge-lesson:${lessonId}:${deletedAt.getTime()}` },
    );
  } catch (err) {
    // The removal stands. Without the job the lesson simply stays in Trash until an admin deletes it permanently.
    logger.error("could not queue the lesson erase", { lessonId, errorName: err instanceof Error ? err.name : "unknown" });
  }
  return { ok: true, eraseOn: iso(new Date(deletedAt.getTime() + TRASH_RETENTION_SEC * 1000)) };
}

/** Brings a lesson back from Trash, to the same place, published or not exactly as it was. */
export async function restoreLesson(input: unknown): Promise<CatalogResult> {
  const parsed = s.lessonIdInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  return (await repo.restoreLessonRow(parsed.data.lessonId)) ? { ok: true } : { ok: false, code: "not_found" };
}

/** Erases a lesson that is in Trash right now (the admin pressed Delete permanently). Its files are removed by a queued job. */
export async function deleteLessonForever(input: unknown): Promise<CatalogResult> {
  const parsed = s.lessonIdInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  const outcome = await repo.eraseTrashedLesson(parsed.data.lessonId);
  if (!outcome.ok) return { ok: false, code: outcome.reason === "not_found" ? "not_found" : "invalid_state" };
  await queueFilePurge(outcome.files);
  return { ok: true };
}

/** Lessons in Trash for the admin, most recently removed first, each with the day it will be erased. */
export async function listTrash(courseSlug: string): Promise<TrashedLessonView[]> {
  const rows = await repo.listTrashedRows(courseSlug);
  return rows.map((r) => ({
    id: r.id,
    title: r.title,
    position: r.position,
    deletedAt: iso(r.deletedAt!),
    eraseOn: iso(new Date(r.deletedAt!.getTime() + TRASH_RETENTION_SEC * 1000)),
  }));
}

/** The skills the admin can pick from while writing a lesson: skills already used, the course's own, then the starters. */
export async function getSkillVocabulary(courseSlug: string): Promise<VocabularyEntry[]> {
  return buildVocabulary(await repo.listSkillsInUse(), getCourse(courseSlug)?.skills ?? []);
}

/**
 * Step 1 of an upload: validate the size, ask the video adapter for an upload URL, remember the video as "uploading".
 * (The adapter is asked first so the row is written once with its `provider_ref`; if the adapter fails, no row exists.)
 */
export async function startVideoUpload(input: unknown): Promise<CatalogResult<{ videoId: string; uploadUrl: string }>> {
  const parsed = s.startVideoUploadInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  const { lessonId, sizeBytes } = parsed.data;
  const lesson = await repo.getLesson(lessonId);
  if (!lesson) return { ok: false, code: "not_found" };

  const videoId = randomUUID();
  const { providerRef, uploadUrl } = await video.createUpload({ videoId, contentType: "video/mp4", sizeBytes });
  await repo.insertVideo({
    id: videoId,
    lessonId,
    provider: env.VIDEO_PROVIDER,
    providerRef,
    declaredSizeBytes: sizeBytes,
  });
  return { ok: true, videoId, uploadUrl };
}

/**
 * Step 3 of an upload (after the browser PUT): check the file with the adapter, then make it the lesson's current
 * video. A missing, empty or wrong-sized file marks the video failed and leaves the old video live. A fast-start
 * warning (`fastStart: false`) is returned, never blocks.
 */
export async function completeVideoUpload(input: unknown): Promise<CatalogResult<{ fastStart: boolean }>> {
  const parsed = s.completeVideoUploadInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  const { videoId, durationSec } = parsed.data;

  const row = await repo.getVideo(videoId);
  if (!row) return { ok: false, code: "not_found" };
  if (row.state !== "uploading") return { ok: false, code: "invalid_state" };

  let checked;
  try {
    checked = await video.markReady(row.providerRef);
  } catch (err) {
    // Storage hiccup: leave the row "uploading" so the admin can press complete again.
    logger.error("video markReady threw", { videoId, errorName: err instanceof Error ? err.name : "unknown" });
    return { ok: false, code: "upload_failed" };
  }
  if (!checked.ok || checked.sizeBytes !== row.declaredSizeBytes) {
    await repo.markVideoFailed(videoId);
    logger.warn("video upload failed the check", { videoId, lessonId: row.lessonId });
    return { ok: false, code: "upload_failed" };
  }

  const outcome = await repo.promoteVideo(
    videoId,
    { sizeBytes: checked.sizeBytes, fastStart: checked.fastStart, durationSec },
    new Date(),
  );
  if (!outcome.ok) return { ok: false, code: outcome.reason === "not_found" ? "not_found" : "invalid_state" };

  if (outcome.oldVideoId) await queuePurgeAfterCommit(outcome.oldVideoId, outcome.replacedAtMs);
  return { ok: true, fastStart: outcome.fastStart };
}

/** After the commit. If queueing fails the swap is still good; the old file is left for the follow-up sweep. */
async function queuePurgeAfterCommit(videoId: string, replacedAtMs: number): Promise<void> {
  try {
    await queueVideoPurge(videoId, replacedAtMs);
  } catch (err) {
    logger.error("could not queue video purge", { videoId, errorName: err instanceof Error ? err.name : "unknown" });
  }
}

/** Every ready upload of a lesson, newest first, labelled live / previous (restorable for 7 days) / expired. */
export async function listVideoHistory(input: unknown): Promise<CatalogResult<{ versions: VideoHistoryEntry[] }>> {
  const parsed = s.lessonIdInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  const lesson = await repo.getLesson(parsed.data.lessonId);
  if (!lesson) return { ok: false, code: "not_found" };
  const rows = await repo.listReadyVideos(lesson.id);
  const versions = rows.map((v): VideoHistoryEntry => {
    const status = v.id === lesson.currentVideoId ? "live" : v.purgedAt ? "expired" : "previous";
    return {
      id: v.id,
      status,
      uploadedAt: v.createdAt.toISOString(),
      durationSec: v.durationSec,
      sizeBytes: v.sizeBytes,
      restorableUntil:
        status === "previous" && v.replacedAt
          ? new Date(v.replacedAt.getTime() + FILE_PURGE_DELAY_SEC * 1000).toISOString()
          : null,
    };
  });
  return { ok: true, versions };
}

/**
 * "Make this the live video": swaps a previous video back to current. The video that was live becomes previous with a
 * fresh 7-day window (its own purge job); nothing is lost. Refuses an expired video (`file_removed`).
 */
export async function makeVideoLive(input: unknown): Promise<CatalogResult> {
  const parsed = s.makeVideoLiveInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  const outcome = await repo.swapLiveVideo(parsed.data.videoId, new Date());
  if (!outcome.ok) return { ok: false, code: outcome.reason };
  if (outcome.oldVideoId) await queuePurgeAfterCommit(outcome.oldVideoId, outcome.replacedAtMs);
  return { ok: true };
}

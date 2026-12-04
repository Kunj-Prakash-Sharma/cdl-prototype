// Background jobs for catalog files. Idempotent: safe to run twice, and a job that throws is retried by the queue.
// Logs carry ids only.
import { z } from "zod";
import { queue } from "@/integrations/queue";
import { storage } from "@/integrations/storage";
import { video } from "@/integrations/video";
import { logger } from "@/lib/logger";
import { FILE_PURGE_DELAY_SEC } from "./limits";
import * as repo from "./repo";

export const VIDEO_PURGE_JOB = "video.purge";

const payloadSchema = z.object({ videoId: z.uuid(), replacedAtMs: z.number().int().positive() });

/**
 * Queues the delayed purge of a replaced video. The job carries the time of the replacement that scheduled it, and the
 * key includes it, so every replacement episode has its own job. No job is ever cancelled (see purgeVideo).
 */
export async function queueVideoPurge(videoId: string, replacedAtMs: number): Promise<void> {
  await queue.enqueue(
    VIDEO_PURGE_JOB,
    { videoId, replacedAtMs },
    { delaySec: FILE_PURGE_DELAY_SEC, singletonKey: `purge:${videoId}:${replacedAtMs}` },
  );
}

/**
 * Removes a replaced video's file 7 days after it was replaced and marks the row purged (history shows "Expired").
 * It acts only if the video is still previous AND its `replaced_at` still equals the time this job was queued for:
 * a swap back, or a later replace, changes that time and turns this job into a no-op. Safe to run twice.
 */
export async function purgeVideo(payload: unknown): Promise<void> {
  const parsed = payloadSchema.safeParse(payload);
  if (!parsed.success) {
    // A malformed job can never become valid: drop it (retrying would loop forever).
    logger.error("video purge job has a bad payload");
    return;
  }
  await repo.purgeReplacedVideo(
    parsed.data.videoId,
    parsed.data.replacedAtMs,
    async (row) => {
      await video.remove(row.providerRef);
      if (row.thumbnailKey) await storage.remove(row.thumbnailKey);
    },
    new Date(),
  );
}

/** The handler the worker registers (worker/handlers.ts). */
export const videoPurgeHandler = (payload: unknown) => purgeVideo(payload);

// ----- Trash and file purge (docs/specs/course-content.md) -----

export const LESSON_PURGE_JOB = "catalog.purge_lesson";
export const FILES_PURGE_JOB = "catalog.purge_files";

const lessonPurgePayload = z.object({ lessonId: z.uuid(), deletedAtMs: z.number().int().positive() });

/** Queues the removal of stored files. Throws if the queue is down. */
export async function queueFilePurge(
  files: { videoRefs: string[]; resourceKeys: string[] },
  delaySec = 0,
): Promise<void> {
  if (files.videoRefs.length === 0 && files.resourceKeys.length === 0) return;
  await queue.enqueue(
    FILES_PURGE_JOB,
    {
      files: [
        ...files.videoRefs.map((ref) => ({ kind: "video" as const, ref })),
        ...files.resourceKeys.map((key) => ({ kind: "resource" as const, key })),
      ],
    },
    delaySec > 0 ? { delaySec } : undefined,
  );
}

/**
 * Day-30 erase of a lesson in Trash. The job carries the time the lesson was removed; if the lesson was restored (or
 * restored and removed again) since, that time no longer matches and nothing is erased. Safe to run twice.
 */
export async function purgeLesson(payload: unknown): Promise<void> {
  const parsed = lessonPurgePayload.safeParse(payload);
  if (!parsed.success) {
    logger.error("lesson purge job has a bad payload");
    return;
  }
  const outcome = await repo.eraseTrashedLesson(parsed.data.lessonId, new Date(parsed.data.deletedAtMs));
  if (!outcome.ok) return; // gone already, restored, or removed again later: nothing to do
  try {
    await queueFilePurge(outcome.files);
  } catch (err) {
    // The rows are already gone, so a retry would find nothing. Say exactly which files are left so they can be removed by hand.
    logger.error("lesson erased but its files could not be queued for removal", {
      lessonId: parsed.data.lessonId,
      videoRefs: outcome.files.videoRefs,
      resourceKeys: outcome.files.resourceKeys,
      errorName: err instanceof Error ? err.name : "unknown",
    });
  }
}

const filesPurgePayload = z.object({
  files: z
    .array(
      z.discriminatedUnion("kind", [
        z.object({ kind: z.literal("video"), ref: z.string().min(1) }),
        z.object({ kind: z.literal("resource"), key: z.string().min(1) }),
      ]),
    )
    .max(500),
});

/** Removes stored files. Idempotent (a missing file is fine); a real storage error throws so the queue retries. */
export async function purgeFiles(payload: unknown): Promise<void> {
  const parsed = filesPurgePayload.safeParse(payload);
  if (!parsed.success) {
    logger.error("file purge job has a bad payload");
    return;
  }
  for (const file of parsed.data.files) {
    if (file.kind === "video") await video.remove(file.ref);
    else await storage.remove(file.key);
  }
}

export const lessonPurgeHandler = (payload: unknown) => purgeLesson(payload);
export const filesPurgeHandler = (payload: unknown) => purgeFiles(payload);

// ----- Sweep of abandoned uploads (docs/specs/admin-redesign.md, hardening item 3) -----

export const UPLOAD_SWEEP_JOB = "catalog.sweep_uploads";
/** Every day at 21:30 UTC (03:00 in India), when nobody is uploading. */
export const UPLOAD_SWEEP_CRON = "30 21 * * *";
/** An upload link lives an hour; anything still "uploading" after a day is abandoned. */
export const ABANDONED_UPLOAD_SEC = 24 * 60 * 60;

/**
 * Marks uploads that never finished as failed and removes their files. Safe to run twice (the second run finds
 * nothing). If the file removal cannot be queued the rows are already failed, so the keys are logged to remove by hand.
 */
export async function sweepAbandonedUploads(now = new Date()): Promise<void> {
  const files = await repo.failAbandonedUploads(new Date(now.getTime() - ABANDONED_UPLOAD_SEC * 1000), now);
  if (files.videoRefs.length === 0 && files.resourceKeys.length === 0) return;
  logger.info("abandoned uploads marked failed", { videos: files.videoRefs.length, files: files.resourceKeys.length });
  try {
    await queueFilePurge(files);
  } catch (err) {
    logger.error("abandoned uploads failed but their files could not be queued for removal", {
      videoRefs: files.videoRefs,
      resourceKeys: files.resourceKeys,
      errorName: err instanceof Error ? err.name : "unknown",
    });
  }
}

export const uploadSweepHandler = () => sweepAbandonedUploads();

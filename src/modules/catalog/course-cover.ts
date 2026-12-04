// A real course's cover image (docs/specs/add-course.md, section 3): upload straight to private storage with a signed
// link (same three steps as a lesson file), verify it arrived, make it the cover, and erase a replaced or removed cover
// 7 days later. Admin functions assume the caller already ran requireAdmin().
import { randomUUID } from "node:crypto";
import { storage } from "@/integrations/storage";
import { logger } from "@/lib/logger";
import {
  COVER_LINK_SEC,
  COVER_MAX_BYTES,
  coverContentTypeOf,
  coverKey,
  isCoverKeyFor,
  validateCoverFile,
} from "./cover-rules";
import { queueFilePurge } from "./jobs";
import { FILE_PURGE_DELAY_SEC } from "./limits";
import * as repo from "./repo";
import * as s from "./schemas";
import type { CatalogResult } from "./types";

const UPLOAD_LINK_SEC = 3600; // same as video and lesson files: the upload link lives an hour

/**
 * Step 1: check the file and give the browser a signed upload link (type and exact size are signed in). Nothing is
 * stored yet: the cover only changes when `completeCoverUpload` has seen the file.
 */
export async function startCoverUpload(
  input: unknown,
): Promise<CatalogResult<{ uploadUrl: string; contentType: string; key: string }>> {
  const parsed = s.startCoverUploadInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  const { slug, fileName, contentType, sizeBytes } = parsed.data;
  if (!(await repo.getCourseRow(slug))) return { ok: false, code: "not_found" };
  const checked = validateCoverFile({ fileName, contentType, sizeBytes });
  if (!checked.ok) return { ok: false, code: checked.code };

  const key = coverKey(slug, randomUUID(), checked.fileName);
  const uploadUrl = await storage.uploadUrl({
    key,
    contentType: checked.contentType,
    sizeBytes,
    expiresInSec: UPLOAD_LINK_SEC,
  });
  return { ok: true, uploadUrl, contentType: checked.contentType, key };
}

/** Queues the erase of a cover file after the safety window. A failure is logged with the key so it can be removed by hand. */
async function queueCoverPurge(key: string): Promise<void> {
  try {
    await queueFilePurge({ videoRefs: [], resourceKeys: [key] }, FILE_PURGE_DELAY_SEC);
  } catch (err) {
    logger.error("cover replaced but its old file could not be queued for removal", {
      resourceKey: key,
      errorName: err instanceof Error ? err.name : "unknown",
    });
  }
}

/**
 * Step 3 (after the browser PUT): check the file is there, is not empty and is within the limit, then make it the
 * cover. The key must sit in this course's own cover folder. The previous cover is erased after 7 days. Repeating the
 * call for the cover that is already set changes nothing.
 */
export async function completeCoverUpload(input: unknown): Promise<CatalogResult> {
  const parsed = s.completeCoverUploadInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  const { slug, key } = parsed.data;
  if (!isCoverKeyFor(slug, key) || !coverContentTypeOf(key)) return { ok: false, code: "invalid_input" };
  const course = await repo.getCourseRow(slug);
  if (!course) return { ok: false, code: "not_found" };
  if (course.coverKey === key) return { ok: true };

  let stored;
  try {
    stored = await storage.head(key);
  } catch (err) {
    logger.error("cover head threw", { slug, errorName: err instanceof Error ? err.name : "unknown" });
    return { ok: false, code: "upload_failed" };
  }
  if (!stored || stored.sizeBytes < 1) return { ok: false, code: "upload_failed" };
  if (stored.sizeBytes > COVER_MAX_BYTES) {
    await storage.remove(key).catch(() => undefined); // never keep an oversized file
    return { ok: false, code: "file_too_large" };
  }
  const changed = await repo.setCourseCover(slug, key, new Date());
  if (!changed) return { ok: false, code: "not_found" };
  if (changed.previous && changed.previous !== key) await queueCoverPurge(changed.previous);
  return { ok: true };
}

/** Back to the generated art. The removed cover file is erased after 7 days. Repeating it is fine. */
export async function removeCover(input: unknown): Promise<CatalogResult> {
  const parsed = s.courseSlugInput.safeParse(input);
  if (!parsed.success) return { ok: false, code: "invalid_input" };
  const changed = await repo.setCourseCover(parsed.data.slug, null, new Date());
  if (!changed) return { ok: false, code: "not_found" };
  if (changed.previous) await queueCoverPurge(changed.previous);
  return { ok: true };
}

/** A short-lived link to show a cover, or null (no cover, or storage could not sign: pages then use the generated art). */
export async function coverViewUrl(key: string | null): Promise<string | null> {
  const contentType = key ? coverContentTypeOf(key) : undefined;
  if (!key || !contentType) return null;
  try {
    return await storage.viewUrl({ key, contentType, expiresInSec: COVER_LINK_SEC });
  } catch (err) {
    logger.warn("cover link could not be made", { errorName: err instanceof Error ? err.name : "unknown" });
    return null;
  }
}

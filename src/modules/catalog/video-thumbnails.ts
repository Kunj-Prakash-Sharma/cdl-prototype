// A video's thumbnail: the browser grabs a frame while it reads the video's length and uploads it straight to private
// storage with the video (docs/specs/admin-redesign.md, R1). It is a bonus: every function here fails soft, because a
// missing or bad picture must never stop a video from going live. Admin-only for now.
import { storage } from "@/integrations/storage";
import { logger } from "@/lib/logger";
import {
  THUMBNAIL_LINK_SEC,
  THUMBNAIL_MAX_BYTES,
  isThumbnailKeyFor,
  thumbnailContentTypeOf,
  thumbnailKey,
  validateThumbnail,
} from "./thumbnail-rules";

const UPLOAD_LINK_SEC = 3600; // same as the video upload link

export type ThumbnailUpload = { uploadUrl: string; contentType: string; key: string };

/** A signed upload link for the picture, or null when the picture is not acceptable or storage cannot sign (the video goes ahead without it). */
export async function startThumbnailUpload(
  videoId: string,
  file: { contentType: string; sizeBytes: number } | undefined,
): Promise<ThumbnailUpload | null> {
  if (!file) return null;
  const checked = validateThumbnail(file);
  if (!checked.ok) return null;
  const key = thumbnailKey(videoId, checked.extension);
  try {
    const uploadUrl = await storage.uploadUrl({
      key,
      contentType: checked.contentType,
      sizeBytes: file.sizeBytes,
      expiresInSec: UPLOAD_LINK_SEC,
    });
    return { uploadUrl, contentType: checked.contentType, key };
  } catch (err) {
    logger.warn("thumbnail upload link could not be made", {
      videoId,
      errorName: err instanceof Error ? err.name : "unknown",
    });
    return null;
  }
}

/**
 * Before the video goes live: the key to keep, or null. The key must be this video's own, the file must be there and
 * within the limit (an oversized file is erased at once). Any problem means "no thumbnail", never an error.
 */
export async function verifyThumbnail(videoId: string, key: string | undefined): Promise<string | null> {
  if (!key || !isThumbnailKeyFor(videoId, key)) return null;
  try {
    const stored = await storage.head(key);
    if (!stored || stored.sizeBytes < 1) return null;
    if (stored.sizeBytes > THUMBNAIL_MAX_BYTES) {
      await storage.remove(key).catch(() => undefined);
      return null;
    }
    return key;
  } catch (err) {
    logger.warn("thumbnail check failed", { videoId, errorName: err instanceof Error ? err.name : "unknown" });
    return null;
  }
}

/** A short-lived link to show a thumbnail, or null (none, or storage could not sign). */
export async function thumbnailViewUrl(key: string | null): Promise<string | null> {
  const contentType = key ? thumbnailContentTypeOf(key) : undefined;
  if (!key || !contentType) return null;
  try {
    return await storage.viewUrl({ key, contentType, expiresInSec: THUMBNAIL_LINK_SEC });
  } catch (err) {
    logger.warn("thumbnail link could not be made", { errorName: err instanceof Error ? err.name : "unknown" });
    return null;
  }
}

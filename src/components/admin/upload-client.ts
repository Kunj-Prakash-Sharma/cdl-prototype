// Browser side of a direct-to-storage upload (used by the video uploader and the lesson dialog's resource files).
// The file never passes through our server: ask for a link, PUT the file (XHR, because fetch cannot report upload
// progress), then tell the server it is done so it can check the file.
import {
  completeResourceUploadAction,
  deleteResourceAction,
  startResourceUploadAction,
} from "@/modules/catalog/actions";
import { validateResourceFile } from "@/modules/catalog/resources";
import type { CatalogErrorCode } from "@/modules/catalog/types";

const MAX_ATTEMPTS = 3; // a failed or dropped PUT is retried on the same link (it lives an hour)

export function putWithProgress(
  url: string,
  file: File,
  contentType: string,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
) {
  return new Promise<boolean>((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", contentType); // must match what was signed into the link
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300);
    xhr.onerror = () => resolve(false);
    xhr.onabort = () => resolve(false);
    signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(file);
  });
}

const RESOURCE_ERROR: Partial<Record<CatalogErrorCode, string>> = {
  invalid_input: "This file cannot be used.",
  file_type_not_allowed: "This file type is not allowed. Use PDF, Word, Excel, PowerPoint, ZIP, PNG, JPG or text.",
  file_too_large: "This file is over 50 MB.",
  too_many_resources: "A lesson can have at most 10 files.",
  not_found: "This lesson no longer exists. Refresh the page.",
  upload_failed: "The file did not arrive intact.",
  invalid_state: "This upload was already finished. Refresh the page.",
  unavailable: "Something went wrong on our side.",
};

/** What a retry may reuse: the resource row and link of an attempt whose file did not arrive. */
export type ResourceAttempt = { resourceId: string; uploadUrl: string; contentType: string };
export type ResourceUploadResult = { ok: true } | { ok: false; message: string; attempt?: ResourceAttempt };

/**
 * Uploads one resource file to a lesson. Pass `attempt` (from an earlier failure) to retry on the same row and link.
 * Never throws: a problem comes back as a plain-words message.
 */
export async function uploadResourceFile(input: {
  lessonId: string;
  file: File;
  attempt?: ResourceAttempt;
  onProgress: (fraction: number) => void;
}): Promise<ResourceUploadResult> {
  const { lessonId, file, onProgress } = input;
  try {
    let attempt = input.attempt;
    if (!attempt) {
      const checked = validateResourceFile({ fileName: file.name, contentType: file.type, sizeBytes: file.size });
      if (!checked.ok) return { ok: false, message: RESOURCE_ERROR[checked.code] ?? RESOURCE_ERROR.unavailable! };
      const start = await startResourceUploadAction({
        lessonId,
        fileName: file.name,
        contentType: file.type,
        sizeBytes: file.size,
      });
      if (!start.ok) return { ok: false, message: RESOURCE_ERROR[start.code] ?? RESOURCE_ERROR.unavailable! };
      attempt = { resourceId: start.resourceId, uploadUrl: start.uploadUrl, contentType: start.contentType };
    }

    let sent = false;
    for (let n = 1; n <= MAX_ATTEMPTS && !sent; n++) {
      sent = await putWithProgress(attempt.uploadUrl, file, attempt.contentType, onProgress);
      if (!sent && n < MAX_ATTEMPTS) await new Promise((r) => setTimeout(r, 1000 * n)); // short back-off
    }
    if (!sent) return { ok: false, message: "The upload did not go through. Check the connection.", attempt };

    const done = await completeResourceUploadAction({ resourceId: attempt.resourceId });
    if (done.ok) return { ok: true };
    if (done.code === "upload_failed") {
      // The server marked this row failed (the file was missing or the wrong size): it cannot be reused. Clear it away
      // (best effort) so the retry starts a fresh row and no dead entry stays on the lesson card.
      await deleteResourceAction({ resourceId: attempt.resourceId }).catch(() => undefined);
      return { ok: false, message: RESOURCE_ERROR.upload_failed! };
    }
    return { ok: false, message: RESOURCE_ERROR[done.code] ?? RESOURCE_ERROR.unavailable!, attempt };
  } catch {
    return { ok: false, message: RESOURCE_ERROR.unavailable! };
  }
}

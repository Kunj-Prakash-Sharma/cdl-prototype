// Rules for a course's cover image (docs/specs/add-course.md, section 3). Pure functions and constants, no server code:
// the admin screen checks a file before uploading and the service checks again, so the browser is never trusted.
import { safeFileName } from "./resources";

export const COVER_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
/** How long the signed link to a cover works. Pages that embed it are made per request, never cached longer than this. */
export const COVER_LINK_SEC = 3600;

/** What may be uploaded as a cover. SVG is not allowed: it can carry script. */
const ALLOWED: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp" };
export const COVER_EXTENSIONS = Object.keys(ALLOWED);
export const COVER_CONTENT_TYPES = [...new Set(Object.values(ALLOWED))];

export type CoverFileResult =
  | { ok: true; fileName: string; contentType: string }
  | { ok: false; code: "invalid_input" | "file_type_not_allowed" | "file_too_large" };

const extensionOf = (name: string): string => {
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot + 1).toLowerCase();
};

/**
 * Checks an image before it is uploaded. The extension must be png, jpg, jpeg or webp; a real declared content type
 * must belong to that extension (a mismatch is refused); an empty or generic type is accepted and replaced by the
 * right one, which is the type signed into the upload link. At most 2 MB.
 */
export function validateCoverFile(file: { fileName: string; contentType: string; sizeBytes: number }): CoverFileResult {
  if (!Number.isInteger(file.sizeBytes) || file.sizeBytes < 1) return { ok: false, code: "invalid_input" };
  const fileName = safeFileName(file.fileName);
  const type = ALLOWED[extensionOf(fileName)];
  if (!type) return { ok: false, code: "file_type_not_allowed" };
  const declared = file.contentType.trim().toLowerCase();
  if (declared !== "" && declared !== "application/octet-stream" && declared !== type) {
    return { ok: false, code: "file_type_not_allowed" };
  }
  if (file.sizeBytes > COVER_MAX_BYTES) return { ok: false, code: "file_too_large" };
  return { ok: true, fileName, contentType: type };
}

/** Where a cover lives in storage. Every upload gets its own folder, so a replaced cover never overwrites the old one. */
export const coverKey = (courseSlug: string, uploadId: string, fileName: string): string =>
  `covers/${courseSlug}/${uploadId}/${fileName}`;

/** True only for a key under this course's own cover folder (the "complete" call must not point at someone else's file). */
export function isCoverKeyFor(courseSlug: string, key: string): boolean {
  return key.startsWith(`covers/${courseSlug}/`) && !key.includes("..") && key.length <= 300;
}

/** The content type to show a stored cover with, from its key's extension (undefined for anything not allowed). */
export const coverContentTypeOf = (key: string): string | undefined => ALLOWED[extensionOf(key)];

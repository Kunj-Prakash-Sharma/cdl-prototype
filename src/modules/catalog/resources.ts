// Rules for resource files (PDF and others) attached to a lesson (docs/specs/course-content.md). Pure functions: the
// admin dialog checks a file before uploading and the service checks again, so the browser is never trusted.
import { RESOURCE_FILE_NAME_MAX, RESOURCE_MAX_BYTES, RESOURCE_TITLE_MAX } from "./content-rules";

/** What may be uploaded. No HTML, SVG, scripts or executables: they can run in a browser or carry malware. */
const ALLOWED: Record<string, readonly string[]> = {
  pdf: ["application/pdf"],
  docx: ["application/vnd.openxmlformats-officedocument.wordprocessingml.document"],
  xlsx: ["application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"],
  pptx: ["application/vnd.openxmlformats-officedocument.presentationml.presentation"],
  zip: ["application/zip", "application/x-zip-compressed"],
  png: ["image/png"],
  jpg: ["image/jpeg"],
  jpeg: ["image/jpeg"],
  txt: ["text/plain"],
};

export const ALLOWED_RESOURCE_EXTENSIONS = Object.keys(ALLOWED);

export type ResourceFileResult =
  | { ok: true; fileName: string; contentType: string; title: string }
  | { ok: false; code: "invalid_input" | "file_type_not_allowed" | "file_too_large" };

const extensionOf = (name: string): string => {
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot + 1).toLowerCase();
};

/**
 * Reduces a file name to letters, digits, space and `. _ -`. Folders, `..`, control characters and leading dots go.
 * The extension is kept when the name has to be shortened.
 */
export function safeFileName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? "";
  let name = base
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "") // accents off
    .replace(/[^A-Za-z0-9 _.-]/g, "_")
    .replace(/\.{2,}/g, ".")
    .replace(/\s+/g, " ")
    .replace(/^[.\s_-]+/, "")
    .trim();
  if (name.length > RESOURCE_FILE_NAME_MAX) {
    const ext = extensionOf(name);
    const stem = name.slice(0, name.length - (ext ? ext.length + 1 : 0));
    const keep = RESOURCE_FILE_NAME_MAX - (ext ? ext.length + 1 : 0);
    name = ext ? `${stem.slice(0, keep)}.${ext}` : stem.slice(0, keep);
  }
  return name || "file";
}

/** The label shown to learners when the admin does not type one: the file name without its extension. */
export function defaultResourceTitle(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  const stem = (dot > 0 ? fileName.slice(0, dot) : fileName).replace(/[_\s]+/g, " ").trim();
  return (stem || "Resource").slice(0, RESOURCE_TITLE_MAX);
}

/**
 * Checks a file before it is uploaded. The extension must be on the allowed list; a declared content type, when the
 * browser gives a real one, must belong to that extension (a mismatch is refused); an empty or generic type is
 * accepted and replaced by the right one, which is the type that gets signed into the upload link.
 */
export function validateResourceFile(file: {
  fileName: string;
  contentType: string;
  sizeBytes: number;
}): ResourceFileResult {
  if (!Number.isInteger(file.sizeBytes) || file.sizeBytes < 1) return { ok: false, code: "invalid_input" };
  const fileName = safeFileName(file.fileName);
  const types = ALLOWED[extensionOf(fileName)];
  if (!types) return { ok: false, code: "file_type_not_allowed" };
  const declared = file.contentType.trim().toLowerCase();
  if (declared !== "" && declared !== "application/octet-stream" && !types.includes(declared)) {
    return { ok: false, code: "file_type_not_allowed" };
  }
  if (file.sizeBytes > RESOURCE_MAX_BYTES) return { ok: false, code: "file_too_large" };
  return { ok: true, fileName, contentType: types[0], title: defaultResourceTitle(fileName) };
}

/** Where a resource lives in storage. Opaque to everything except the storage adapter. */
export const resourceKey = (resourceId: string, fileName: string): string => `resources/${resourceId}/${fileName}`;

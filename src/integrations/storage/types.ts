/**
 * Private file storage for things that are not video (resource files, later report PDFs). Keys are opaque to callers:
 * only the module that owns the files builds them. Links are short-lived and signed; nothing is ever public.
 */
export interface StorageProvider {
  /** A signed link for ONE browser PUT. The content type and exact size are signed in, so the upload cannot differ. */
  uploadUrl(input: { key: string; contentType: string; sizeBytes: number; expiresInSec: number }): Promise<string>;
  /** A signed link that downloads the file as an attachment named `fileName` (never shown inline in the browser). */
  downloadUrl(input: { key: string; fileName: string; contentType?: string; expiresInSec: number }): Promise<string>;
  /** A signed link that shows the file inline (for an image in an `<img>`), never as a download. Short-lived. */
  viewUrl(input: { key: string; contentType: string; expiresInSec: number }): Promise<string>;
  /** The stored size, or `null` when the key does not exist. */
  head(key: string): Promise<{ sizeBytes: number } | null>;
  /** Deletes the file. Idempotent: no error if it is already gone. */
  remove(key: string): Promise<void>;
}

/** `Content-Disposition` for a download: attachment, with a plain and a UTF-8 file name, safe against quotes and line breaks. */
export function attachmentDisposition(fileName: string): string {
  const plain = fileName.replace(/[^\x20-\x7e]/g, "_").replace(/["\\;]/g, "_");
  return `attachment; filename="${plain}"; filename*=UTF-8''${encodeURIComponent(fileName).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;
}

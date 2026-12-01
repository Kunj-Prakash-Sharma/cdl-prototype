import type { StorageProvider } from "./types";

/**
 * Fake storage for dev and tests, like the fake video adapter: uploads go to our own dev route (which discards the
 * body), the declared size is kept in memory so `head` can answer, and downloads come from a dev route that returns a
 * tiny placeholder file. Nothing leaves the machine.
 */
export function createFakeStorage(): StorageProvider {
  const sizes = new Map<string, number>();
  return {
    async uploadUrl({ key, sizeBytes }) {
      sizes.set(key, sizeBytes);
      return `/api/dev/fake-resource/${key}`;
    },
    async downloadUrl({ key, fileName, expiresInSec }) {
      return `/api/dev/fake-resource/${key}?name=${encodeURIComponent(fileName)}&exp=${Date.now() + expiresInSec * 1000}`;
    },
    async viewUrl({ key, expiresInSec }) {
      return `/api/dev/fake-resource/${key}?view=1&exp=${Date.now() + expiresInSec * 1000}`;
    },
    async head(key) {
      const sizeBytes = sizes.get(key);
      return sizeBytes === undefined ? null : { sizeBytes };
    },
    async remove(key) {
      sizes.delete(key);
    },
  };
}

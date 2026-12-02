import { describe, expect, it } from "vitest";
import { createFakeStorage } from "./fake";
import { attachmentDisposition } from "./types";

describe("fake storage", () => {
  it("uploadUrl points at the dev route and remembers the declared size for head", async () => {
    const storage = createFakeStorage();
    const url = await storage.uploadUrl({
      key: "resources/a/b.pdf",
      contentType: "application/pdf",
      sizeBytes: 99,
      expiresInSec: 60,
    });
    expect(url).toBe("/api/dev/fake-resource/resources/a/b.pdf");
    expect(await storage.head("resources/a/b.pdf")).toEqual({ sizeBytes: 99 });
  });

  it("head is null for a key that was never uploaded, and after remove (which may be repeated)", async () => {
    const storage = createFakeStorage();
    expect(await storage.head("nope")).toBeNull();
    await storage.uploadUrl({ key: "k", contentType: "text/plain", sizeBytes: 5, expiresInSec: 60 });
    await storage.remove("k");
    await expect(storage.remove("k")).resolves.toBeUndefined();
    expect(await storage.head("k")).toBeNull();
  });

  it("each instance keeps its own memory", async () => {
    const one = createFakeStorage();
    const two = createFakeStorage();
    await one.uploadUrl({ key: "k", contentType: "text/plain", sizeBytes: 5, expiresInSec: 60 });
    expect(await two.head("k")).toBeNull();
  });

  it("downloadUrl carries the file name and an expiry", async () => {
    const before = Date.now();
    const url = new URL(
      await createFakeStorage().downloadUrl({ key: "resources/a/b.pdf", fileName: "My notes.pdf", expiresInSec: 300 }),
      "http://localhost",
    );
    expect(url.pathname).toBe("/api/dev/fake-resource/resources/a/b.pdf");
    expect(url.searchParams.get("name")).toBe("My notes.pdf");
    expect(Number(url.searchParams.get("exp"))).toBeGreaterThanOrEqual(before + 300_000);
  });
});

describe("attachmentDisposition", () => {
  it("is an attachment with a plain and a UTF-8 name", () => {
    expect(attachmentDisposition("notes.pdf")).toBe(`attachment; filename="notes.pdf"; filename*=UTF-8''notes.pdf`);
  });

  it("keeps non-ASCII letters only in the UTF-8 part", () => {
    const out = attachmentDisposition("Résumé.pdf");
    expect(out).toContain('filename="R_sum_.pdf"');
    expect(out).toContain("filename*=UTF-8''R%C3%A9sum%C3%A9.pdf");
  });

  it("removes quotes, backslashes, semicolons and line breaks from the plain name", () => {
    const out = attachmentDisposition('a"b\\c;d\r\ne.pdf');
    expect(out).toContain('filename="a_b_c_d__e.pdf"');
    expect(out).not.toMatch(/[\r\n]/);
  });

  it("percent-encodes characters that would end the UTF-8 part", () => {
    expect(attachmentDisposition("it's (1).pdf")).toContain("filename*=UTF-8''it%27s%20%281%29.pdf");
  });
});

describe("fake storage: viewUrl", () => {
  it("points at the dev route in view mode with an expiry, and carries no download name", async () => {
    const before = Date.now();
    const url = new URL(
      await createFakeStorage().viewUrl({ key: "covers/c/a.png", contentType: "image/png", expiresInSec: 3600 }),
      "http://localhost",
    );
    expect(url.pathname).toBe("/api/dev/fake-resource/covers/c/a.png");
    expect(url.searchParams.has("view")).toBe(true);
    expect(url.searchParams.has("name")).toBe(false);
    expect(Number(url.searchParams.get("exp"))).toBeGreaterThanOrEqual(before + 3600 * 1000);
  });
});

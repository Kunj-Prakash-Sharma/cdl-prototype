import { DeleteObjectCommand, HeadObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { describe, expect, it, vi } from "vitest";
import { createS3Client } from "../aws";
import { createS3Storage } from "./s3";

// Presigning is offline math, so a real client with dummy credentials is enough. Only `send` is stubbed.
process.env.AWS_ACCESS_KEY_ID ??= "AKIATESTTESTTESTTEST";
process.env.AWS_SECRET_ACCESS_KEY ??= "test-secret-test-secret-test-secret-00";

function storageWith(handler: (cmd: unknown) => unknown) {
  const client: S3Client = createS3Client("ap-south-1");
  vi.spyOn(client, "send").mockImplementation(((cmd: unknown) => Promise.resolve(handler(cmd))) as never);
  return createS3Storage({ client, bucket: "test-bucket" });
}
const plain = () => createS3Storage({ client: createS3Client("ap-south-1"), bucket: "test-bucket" });

describe("s3 storage: uploadUrl", () => {
  it("is a presigned PUT for the key with content type and size signed, and no checksum parameters", async () => {
    const url = new URL(
      await plain().uploadUrl({
        key: "resources/abc/notes.pdf",
        contentType: "application/pdf",
        sizeBytes: 1234,
        expiresInSec: 600,
      }),
    );
    expect(url.hostname).toContain("test-bucket");
    expect(url.pathname).toBe("/resources/abc/notes.pdf");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("600");
    const signed = url.searchParams.get("X-Amz-SignedHeaders") ?? "";
    expect(signed).toContain("content-length");
    expect(signed).toContain("content-type");
    expect(url.toString().toLowerCase()).not.toContain("checksum");
  });
});

describe("s3 storage: downloadUrl", () => {
  it("is a presigned GET that downloads as an attachment with the given name", async () => {
    const url = new URL(
      await plain().downloadUrl({
        key: "resources/abc/notes.pdf",
        fileName: "notes.pdf",
        contentType: "application/pdf",
        expiresInSec: 300,
      }),
    );
    expect(url.pathname).toBe("/resources/abc/notes.pdf");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(url.searchParams.get("response-content-disposition")).toContain('attachment; filename="notes.pdf"');
    expect(url.searchParams.get("response-content-type")).toBe("application/pdf");
  });

  it("cannot be turned into a header injection by a hostile file name", async () => {
    const url = new URL(
      await plain().downloadUrl({ key: "k", fileName: 'a"b\r\nSet-Cookie: x=1.pdf', expiresInSec: 300 }),
    );
    const disposition = url.searchParams.get("response-content-disposition") ?? "";
    expect(disposition).not.toMatch(/[\r\n]/);
    expect(disposition.match(/"/g)).toHaveLength(2); // only the two quotes we add around the plain name
  });
});

describe("s3 storage: viewUrl", () => {
  it("is a presigned GET that shows the file inline with its type, and expires", async () => {
    const url = new URL(await plain().viewUrl({ key: "covers/c/a.png", contentType: "image/png", expiresInSec: 3600 }));
    expect(url.pathname).toBe("/covers/c/a.png");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("3600");
    expect(url.searchParams.get("response-content-disposition")).toBe("inline");
    expect(url.searchParams.get("response-content-type")).toBe("image/png");
  });
});

describe("s3 storage: head and remove", () => {
  it("head returns the size, or null when S3 answers 404", async () => {
    expect(await storageWith(() => ({ ContentLength: 4321 })).head("k")).toEqual({ sizeBytes: 4321 });
    const missing = storageWith(() => {
      throw Object.assign(new Error("nf"), { name: "NotFound", $metadata: { httpStatusCode: 404 } });
    });
    expect(await missing.head("k")).toBeNull();
  });

  it("head rethrows other errors, such as access denied", async () => {
    const denied = storageWith(() => {
      throw Object.assign(new Error("denied"), { name: "Forbidden", $metadata: { httpStatusCode: 403 } });
    });
    await expect(denied.head("k")).rejects.toThrow("denied");
  });

  it("head asks about the right key", async () => {
    const seen: unknown[] = [];
    await storageWith((cmd) => {
      seen.push(cmd);
      return { ContentLength: 1 };
    }).head("resources/x/y.pdf");
    expect(seen[0]).toBeInstanceOf(HeadObjectCommand);
    expect((seen[0] as HeadObjectCommand).input).toMatchObject({ Bucket: "test-bucket", Key: "resources/x/y.pdf" });
  });

  it("remove deletes the key and may be repeated", async () => {
    const seen: unknown[] = [];
    const storage = storageWith((cmd) => {
      seen.push(cmd);
      return {};
    });
    await expect(storage.remove("resources/x/y.pdf")).resolves.toBeUndefined();
    await expect(storage.remove("resources/x/y.pdf")).resolves.toBeUndefined();
    expect(seen).toHaveLength(2);
    expect(seen[0]).toBeInstanceOf(DeleteObjectCommand);
    expect((seen[0] as DeleteObjectCommand).input).toMatchObject({ Bucket: "test-bucket", Key: "resources/x/y.pdf" });
  });
});

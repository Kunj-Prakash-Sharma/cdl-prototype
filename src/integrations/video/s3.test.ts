import { generateKeyPairSync } from "node:crypto";
import { GetObjectCommand, HeadObjectCommand, type S3Client } from "@aws-sdk/client-s3";
import { describe, expect, it, vi } from "vitest";
import { createS3Client, createS3Video, normalizePrivateKey } from "./s3";

// Presigning is offline math, so a real client with dummy credentials is enough. Only `send` is stubbed.
process.env.AWS_ACCESS_KEY_ID ??= "AKIATESTTESTTESTTEST";
process.env.AWS_SECRET_ACCESS_KEY ??= "test-secret-test-secret-test-secret-00";

const { privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

function box(type: string, size: number): Uint8Array {
  const b = new Uint8Array(size);
  new DataView(b.buffer).setUint32(0, size);
  b.set(
    [...type].map((c) => c.charCodeAt(0)),
    4,
  );
  return b;
}
const concat = (...parts: Uint8Array[]) => Uint8Array.from(parts.flatMap((p) => [...p]));
const FAST = concat(box("ftyp", 24), box("moov", 100), box("mdat", 100));
const SLOW = concat(box("ftyp", 24), box("mdat", 100), box("moov", 100));

type Reply = { ContentLength?: number; Body?: { transformToByteArray: () => Promise<Uint8Array> } };
function stubbed(handler: (cmd: unknown) => Reply | Promise<Reply>): S3Client {
  const client = createS3Client("ap-south-1");
  vi.spyOn(client, "send").mockImplementation(((cmd: unknown) => Promise.resolve(handler(cmd))) as never);
  return client;
}
const body = (bytes: Uint8Array) => ({ Body: { transformToByteArray: async () => bytes } });
const adapter = (client: S3Client, cdn?: Parameters<typeof createS3Video>[0]["cdn"]) =>
  createS3Video({ client, bucket: "test-bucket", cdn });

describe("s3 video adapter: createUpload", () => {
  it("gives a presigned PUT for videos/<id>.mp4 with content-type and content-length signed", async () => {
    const { providerRef, uploadUrl } = await adapter(createS3Client("ap-south-1")).createUpload({
      videoId: "abc",
      contentType: "video/mp4",
      sizeBytes: 500,
    });
    expect(providerRef).toBe("videos/abc.mp4");
    const url = new URL(uploadUrl);
    expect(url.hostname).toContain("test-bucket");
    expect(url.pathname).toBe("/videos/abc.mp4");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("3600");
    const signed = url.searchParams.get("X-Amz-SignedHeaders") ?? "";
    expect(signed).toContain("content-length");
    expect(signed).toContain("content-type");
  });

  it("adds no checksum parameters (a browser upload cannot send them)", async () => {
    const { uploadUrl } = await adapter(createS3Client("ap-south-1")).createUpload({
      videoId: "abc",
      contentType: "video/mp4",
      sizeBytes: 500,
    });
    expect(uploadUrl.toLowerCase()).not.toContain("checksum");
  });
});

describe("s3 video adapter: markReady", () => {
  it("not_found when S3 answers 404", async () => {
    const client = stubbed(() => {
      throw Object.assign(new Error("nf"), { name: "NotFound", $metadata: { httpStatusCode: 404 } });
    });
    expect(await adapter(client).markReady("videos/x.mp4")).toEqual({ ok: false, reason: "not_found" });
  });

  it("rethrows other S3 errors (for example access denied)", async () => {
    const client = stubbed(() => {
      throw Object.assign(new Error("denied"), { name: "Forbidden", $metadata: { httpStatusCode: 403 } });
    });
    await expect(adapter(client).markReady("videos/x.mp4")).rejects.toThrow("denied");
  });

  it("empty for a zero-byte object", async () => {
    const client = stubbed(() => ({ ContentLength: 0 }));
    expect(await adapter(client).markReady("videos/x.mp4")).toEqual({ ok: false, reason: "empty" });
  });

  it("ready with the real size and fastStart true when moov comes first", async () => {
    const client = stubbed((cmd) => (cmd instanceof HeadObjectCommand ? { ContentLength: 9_999 } : body(FAST)));
    expect(await adapter(client).markReady("videos/x.mp4")).toEqual({ ok: true, sizeBytes: 9_999, fastStart: true });
  });

  it("fastStart false when mdat comes first", async () => {
    const client = stubbed((cmd) => (cmd instanceof HeadObjectCommand ? { ContentLength: 9_999 } : body(SLOW)));
    expect(await adapter(client).markReady("videos/x.mp4")).toMatchObject({ ok: true, fastStart: false });
  });

  it("reads the first 64 KB, then up to 1 MB when the answer is unknown, then gives up as not fast-start", async () => {
    const ranges: string[] = [];
    const client = stubbed((cmd) => {
      if (cmd instanceof HeadObjectCommand) return { ContentLength: 50_000_000 };
      ranges.push((cmd as GetObjectCommand).input.Range ?? "");
      return body(box("ftyp", 24)); // neither moov nor mdat in view
    });
    expect(await adapter(client).markReady("videos/x.mp4")).toMatchObject({ ok: true, fastStart: false });
    expect(ranges).toEqual(["bytes=0-65535", "bytes=0-1048575"]);
  });
});

describe("s3 video adapter: getPlayback", () => {
  it("returns a CloudFront signed URL when a CDN is configured", async () => {
    const cdn = { baseUrl: "https://d111.cloudfront.net/", keyPairId: "KTEST", privateKey };
    const before = Date.now();
    const { url, expiresAt } = await adapter(createS3Client("ap-south-1"), cdn).getPlayback({
      providerRef: "videos/abc.mp4",
      expiresInSec: 7200,
    });
    const u = new URL(url);
    expect(u.origin + u.pathname).toBe("https://d111.cloudfront.net/videos/abc.mp4");
    expect(u.searchParams.get("Key-Pair-Id")).toBe("KTEST");
    expect(u.searchParams.get("Signature")).toBeTruthy();
    expect(Number(u.searchParams.get("Expires")) * 1000).toBeGreaterThanOrEqual(before + 7200 * 1000 - 1000);
    expect(expiresAt.getTime()).toBeGreaterThanOrEqual(before + 7200 * 1000);
  });

  it("falls back to an S3 presigned GET without a CDN", async () => {
    const { url } = await adapter(createS3Client("ap-south-1")).getPlayback({
      providerRef: "videos/abc.mp4",
      expiresInSec: 600,
    });
    const u = new URL(url);
    expect(u.hostname).toContain("test-bucket");
    expect(u.pathname).toBe("/videos/abc.mp4");
    expect(u.searchParams.get("X-Amz-Expires")).toBe("600");
  });

  it("accepts the private key as \\n-escaped text or base64", () => {
    const escaped = privateKey.replace(/\n/g, "\\n");
    const b64 = Buffer.from(privateKey).toString("base64");
    expect(normalizePrivateKey(escaped)).toBe(privateKey.trim());
    expect(normalizePrivateKey(b64)).toBe(privateKey.trim());
  });
});

describe("s3 video adapter: remove", () => {
  it("deletes the key and does not fail when it is already gone", async () => {
    const sent: string[] = [];
    const client = stubbed((cmd) => {
      sent.push((cmd as { input: { Key: string } }).input.Key);
      return {};
    });
    await expect(adapter(client).remove("videos/x.mp4")).resolves.toBeUndefined();
    expect(sent).toEqual(["videos/x.mp4"]);
  });
});

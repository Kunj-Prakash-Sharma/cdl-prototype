import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl as signCloudFrontUrl } from "@aws-sdk/cloudfront-signer";
import { getSignedUrl as presign } from "@aws-sdk/s3-request-presigner";
import { createS3Client, isS3NotFound } from "../aws";
import { isFastStart } from "./mp4";
import type { VideoProvider } from "./types";

const UPLOAD_URL_TTL_SEC = 3600; // spec: the upload link lives 1 hour
const FIRST_READ_BYTES = 64 * 1024; // enough for the moov/mdat order of almost every file
const MAX_READ_BYTES = 1024 * 1024; // spec: look at up to 1 MB, then treat "unknown" as not fast-start

export { createS3Client };

export interface CdnConfig {
  /** CloudFront address, e.g. https://dxxxx.cloudfront.net (no trailing slash needed). */
  baseUrl: string;
  keyPairId: string;
  /** PEM text. See `normalizePrivateKey` for the accepted shapes. */
  privateKey: string;
}

export interface S3VideoConfig {
  client: S3Client;
  bucket: string;
  /** Without it, playback links are S3 presigned links (dev only: env validation requires a CDN in production). */
  cdn?: CdnConfig;
}

/** A PEM in one env line loses its line breaks: accept "\n"-escaped text or the whole PEM in base64. */
export function normalizePrivateKey(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.includes("BEGIN")) return trimmed.replace(/\\n/g, "\n").trim();
  return Buffer.from(trimmed, "base64").toString("utf8").trim();
}

async function readRange(client: S3Client, bucket: string, key: string, lastByte: number): Promise<Uint8Array> {
  const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key, Range: `bytes=0-${lastByte}` }));
  return (await res.Body?.transformToByteArray()) ?? new Uint8Array();
}

/** S3 (+ CloudFront) video adapter (D95): the client's MP4 is stored as uploaded and played as is. */
export function createS3Video({ client, bucket, cdn }: S3VideoConfig): VideoProvider {
  const cdnBase = cdn?.baseUrl.replace(/\/+$/, "");
  const cdnKey = cdn ? normalizePrivateKey(cdn.privateKey) : undefined;

  return {
    async createUpload({ videoId, contentType, sizeBytes }) {
      const providerRef = `videos/${videoId}.mp4`;
      // Content-Type and Content-Length are signed, so the browser can only upload what the service validated.
      const uploadUrl = await presign(
        client,
        new PutObjectCommand({ Bucket: bucket, Key: providerRef, ContentType: contentType, ContentLength: sizeBytes }),
        { expiresIn: UPLOAD_URL_TTL_SEC, signableHeaders: new Set(["content-type", "content-length"]) },
      );
      return { providerRef, uploadUrl };
    },

    async markReady(providerRef) {
      let sizeBytes: number;
      try {
        const head = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: providerRef }));
        sizeBytes = head.ContentLength ?? 0;
      } catch (err) {
        if (isS3NotFound(err)) return { ok: false, reason: "not_found" };
        throw err;
      }
      if (sizeBytes === 0) return { ok: false, reason: "empty" };

      let fastStart = isFastStart(await readRange(client, bucket, providerRef, FIRST_READ_BYTES - 1));
      if (fastStart === null && sizeBytes > FIRST_READ_BYTES) {
        fastStart = isFastStart(await readRange(client, bucket, providerRef, MAX_READ_BYTES - 1));
      }
      return { ok: true, sizeBytes, fastStart: fastStart === true };
    },

    async getPlayback({ providerRef, expiresInSec }) {
      const expiresAt = new Date(Date.now() + expiresInSec * 1000);
      if (cdn && cdnBase && cdnKey) {
        const url = signCloudFrontUrl({
          url: `${cdnBase}/${providerRef}`,
          keyPairId: cdn.keyPairId,
          privateKey: cdnKey,
          dateLessThan: expiresAt,
        });
        return { url, expiresAt };
      }
      const url = await presign(client, new GetObjectCommand({ Bucket: bucket, Key: providerRef }), {
        expiresIn: expiresInSec,
      });
      return { url, expiresAt };
    },

    async remove(providerRef) {
      // S3 answers 204 whether or not the key exists, so this is idempotent.
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: providerRef }));
    },
  };
}

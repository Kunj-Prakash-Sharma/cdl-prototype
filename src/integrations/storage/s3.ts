import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl as presign } from "@aws-sdk/s3-request-presigner";
import { isS3NotFound } from "../aws";
import { attachmentDisposition, type StorageProvider } from "./types";

/**
 * S3 storage adapter: presigned PUT and GET links on a private bucket. Credentials come from the SDK's own chain (.env
 * locally, the task role on ECS). The client must come from `createS3Client` (checksum add-ons off), or a browser PUT
 * would be refused.
 */
export function createS3Storage({ client, bucket }: { client: S3Client; bucket: string }): StorageProvider {
  return {
    async uploadUrl({ key, contentType, sizeBytes, expiresInSec }) {
      return presign(
        client,
        new PutObjectCommand({ Bucket: bucket, Key: key, ContentType: contentType, ContentLength: sizeBytes }),
        { expiresIn: expiresInSec, signableHeaders: new Set(["content-type", "content-length"]) },
      );
    },

    async downloadUrl({ key, fileName, contentType, expiresInSec }) {
      return presign(
        client,
        new GetObjectCommand({
          Bucket: bucket,
          Key: key,
          ResponseContentDisposition: attachmentDisposition(fileName),
          ...(contentType ? { ResponseContentType: contentType } : {}),
        }),
        { expiresIn: expiresInSec },
      );
    },

    async viewUrl({ key, contentType, expiresInSec }) {
      return presign(
        client,
        new GetObjectCommand({
          Bucket: bucket,
          Key: key,
          ResponseContentDisposition: "inline",
          ResponseContentType: contentType,
        }),
        { expiresIn: expiresInSec },
      );
    },

    async head(key) {
      try {
        const res = await client.send(new HeadObjectCommand({ Bucket: bucket, Key: key }));
        return { sizeBytes: res.ContentLength ?? 0 };
      } catch (err) {
        if (isS3NotFound(err)) return null;
        throw err;
      }
    },

    async remove(key) {
      // S3 answers 204 whether or not the key exists, so this is idempotent.
      await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    },
  };
}

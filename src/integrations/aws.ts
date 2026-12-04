// Shared by the S3-backed adapters (video and storage). Not a wrapper of its own: just the two helpers both need.
import { S3Client } from "@aws-sdk/client-s3";

/**
 * The S3 client with checksum add-ons turned off unless S3 requires them. The SDK's default adds CRC32 checksum
 * parameters to presigned PUT URLs; a browser upload does not send them, so the upload would fail. No credentials here:
 * the SDK finds them itself (.env locally, the task role on ECS).
 */
export function createS3Client(region: string): S3Client {
  return new S3Client({
    region,
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
}

/** True when S3 says the key does not exist (by status code first: the error name varies between calls). */
export function isS3NotFound(err: unknown): boolean {
  const status = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
  return (
    status === 404 ||
    (err as { name?: string })?.name === "NotFound" ||
    (err as { name?: string })?.name === "NoSuchKey"
  );
}

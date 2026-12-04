import { env } from "@/lib/env";
import { pickAdapter } from "../pick";
import { createS3Client } from "../aws";
import { createFakeStorage } from "./fake";
import { createS3Storage } from "./s3";
import type { StorageProvider } from "./types";

export type { StorageProvider } from "./types";
export const storage: StorageProvider = pickAdapter(
  "storage",
  env.STORAGE_PROVIDER,
  {
    fake: () => createFakeStorage(),
    // env-schema guarantees a bucket when STORAGE_PROVIDER=s3 (STORAGE_BUCKET, or the video bucket).
    s3: () =>
      createS3Storage({
        client: createS3Client(env.AWS_REGION),
        bucket: (env.STORAGE_BUCKET ?? env.VIDEO_BUCKET) as string,
      }),
  },
  env.NODE_ENV,
);

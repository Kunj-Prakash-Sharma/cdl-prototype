import { env } from "@/lib/env";
import { pickAdapter } from "../pick";
import { createFakeVideo } from "./fake";
import { createS3Client, createS3Video } from "./s3";
import type { VideoProvider } from "./types";

export type { MarkReadyResult, VideoProvider, VideoState } from "./types";
export const video: VideoProvider = pickAdapter(
  "video",
  env.VIDEO_PROVIDER,
  {
    fake: () => createFakeVideo(env.NODE_ENV === "production" ? undefined : env.FAKE_VIDEO_SAMPLE_URL),
    s3: () => {
      // env-schema guarantees the bucket (and, in production, the CloudFront settings) when VIDEO_PROVIDER=s3.
      const cdn =
        env.VIDEO_CDN_BASE_URL && env.CLOUDFRONT_KEY_PAIR_ID && env.CLOUDFRONT_PRIVATE_KEY
          ? {
              baseUrl: env.VIDEO_CDN_BASE_URL,
              keyPairId: env.CLOUDFRONT_KEY_PAIR_ID,
              privateKey: env.CLOUDFRONT_PRIVATE_KEY,
            }
          : undefined;
      return createS3Video({ client: createS3Client(env.AWS_REGION), bucket: env.VIDEO_BUCKET as string, cdn });
    },
  },
  env.NODE_ENV,
);

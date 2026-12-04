// Vitest setup file for integration tests (INT=1 only). Runs in every test worker BEFORE the test file imports
// `@/lib/env`, so the app connects to the test database. DATABASE_URL is overwritten on purpose: even if the
// shell has the dev URL set, integration tests never touch it.
import { assertTestDbUrl, loadDotEnv } from "./test-db";

loadDotEnv();
process.env.DATABASE_URL = assertTestDbUrl(process.env.TEST_DATABASE_URL);

// Video always runs on the fake adapter in tests, whatever the developer's .env says (a real bucket and AWS keys there
// would make these tests touch real storage). Also drop the AWS settings, so a test cannot reach the real SDK by accident.
process.env.VIDEO_PROVIDER = "fake";
process.env.STORAGE_PROVIDER = "fake";
for (const key of [
  "AWS_ACCESS_KEY_ID",
  "AWS_SECRET_ACCESS_KEY",
  "VIDEO_BUCKET",
  "STORAGE_BUCKET",
  "VIDEO_CDN_BASE_URL",
  "CLOUDFRONT_KEY_PAIR_ID",
  "CLOUDFRONT_PRIVATE_KEY",
]) {
  delete process.env[key];
}

// Payments always use the fake adapter here, even when .env switches the app to Razorpay: tests never call the gateway.
process.env.PAYMENTS_PROVIDER = "fake";
// D107 locked codes need the HMAC key: a fixed test key unless .env sets one, so tests never depend on a dev's .env.
process.env.PHONE_MATCH_KEY ??= "int-test-only-phone-match-key-0123456789";

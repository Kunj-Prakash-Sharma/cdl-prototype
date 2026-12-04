// Vitest setup file for integration tests (INT=1 only). Runs in every test worker BEFORE the test file imports
// `@/lib/env`, so the app connects to the test database. DATABASE_URL is overwritten on purpose: even if the
// shell has the dev URL set, integration tests never touch it.
import { assertTestDbUrl, loadDotEnv } from "./test-db";

loadDotEnv();
process.env.DATABASE_URL = assertTestDbUrl(process.env.TEST_DATABASE_URL);
// Payments always use the fake adapter here, even when .env switches the app to Razorpay: tests never call the gateway.
process.env.PAYMENTS_PROVIDER = "fake";
// D107 locked codes need the HMAC key: a fixed test key unless .env sets one, so tests never depend on a dev's .env.
process.env.PHONE_MATCH_KEY ??= "int-test-only-phone-match-key-0123456789";

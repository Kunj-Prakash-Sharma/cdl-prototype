// Dev check of the real S3 video adapter (docs/specs/video.md, Phase B "Verification"). Uploads one MP4 through a
// presigned link, checks the safeguards, plays it through the signed link, then deletes it. Costs a few cents at most.
//   npm run video:check -- path/to/lecture.mp4
// Needs VIDEO_PROVIDER=s3, VIDEO_BUCKET and AWS keys in .env. It never prints a signed link or a key.
import { randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import { parseEnv } from "@/lib/env-schema";

const env = parseEnv();
if (env.NODE_ENV === "production") {
  console.error("video:check refuses to run in production");
  process.exit(1);
}
if (env.VIDEO_PROVIDER !== "s3") {
  console.error("Set VIDEO_PROVIDER=s3 in .env first (it is", env.VIDEO_PROVIDER + ")");
  process.exit(1);
}

const results: { name: string; ok: boolean; detail: string }[] = [];
function check(name: string, ok: boolean, detail = "") {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + detail + ")" : ""}`);
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const file = process.argv[2];
  if (!file) throw new Error("usage: npm run video:check -- path/to/lecture.mp4");
  const { video } = await import("@/integrations/video");
  const bytes = await readFile(file);
  const mode = env.VIDEO_CDN_BASE_URL ? "CloudFront signed link" : "S3 presigned link (no CDN configured)";
  console.log(`file: ${(bytes.length / 1048576).toFixed(1)} MB   playback: ${mode}\n`);

  // 1. upload with the right size
  const id = `check-${randomUUID()}`;
  const up = await video.createUpload({ videoId: id, contentType: "video/mp4", sizeBytes: bytes.length });
  check("upload link carries no checksum parameters", !up.uploadUrl.toLowerCase().includes("checksum"));
  const put = await fetch(up.uploadUrl, { method: "PUT", headers: { "Content-Type": "video/mp4" }, body: bytes });
  check("PUT with the declared size is accepted", put.ok, `HTTP ${put.status}`);

  // 2. safeguard: a body of a different size must be refused (Content-Length is signed)
  const wrongId = `check-${randomUUID()}`;
  const wrong = await video.createUpload({ videoId: wrongId, contentType: "video/mp4", sizeBytes: bytes.length });
  const bad = await fetch(wrong.uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": "video/mp4" },
    body: bytes.subarray(0, 1000),
  });
  check("PUT with a different size is refused", bad.status === 403, `HTTP ${bad.status}`);
  const badType = await video.createUpload({
    videoId: `check-${randomUUID()}`,
    contentType: "video/mp4",
    sizeBytes: 1000,
  });
  const wrongType = await fetch(badType.uploadUrl, {
    method: "PUT",
    headers: { "Content-Type": "text/html" },
    body: bytes.subarray(0, 1000),
  });
  check("PUT with a different content type is refused", wrongType.status === 403, `HTTP ${wrongType.status}`);

  // 3. markReady
  const ready = await video.markReady(up.providerRef);
  check(
    "markReady: ok, right size, fast-start",
    ready.ok && ready.sizeBytes === bytes.length && ready.fastStart,
    JSON.stringify(ready),
  );
  check(
    "markReady: a file that was never uploaded is not_found",
    JSON.stringify(await video.markReady(wrong.providerRef)) === JSON.stringify({ ok: false, reason: "not_found" }),
  );

  // 4. playback
  const play = await video.getPlayback({ providerRef: up.providerRef, expiresInSec: 120 });
  const head = await fetch(play.url, { headers: { Range: "bytes=0-99" } });
  const got = new Uint8Array(await head.arrayBuffer());
  check(
    "signed link plays: a ranged read answers 206 with 100 bytes (seeking works)",
    head.status === 206 && got.length === 100,
    `HTTP ${head.status}`,
  );
  check(
    "served as video/mp4",
    (head.headers.get("content-type") ?? "").startsWith("video/mp4"),
    head.headers.get("content-type") ?? "none",
  );
  const tampered = await fetch(play.url.replace(/(Signature|X-Amz-Signature)=[^&]+/, "$1=00"), {
    headers: { Range: "bytes=0-9" },
  });
  check("a link with a broken signature is refused", tampered.status === 403, `HTTP ${tampered.status}`);

  // 5. expiry
  const short = await video.getPlayback({ providerRef: up.providerRef, expiresInSec: 2 });
  await sleep(4000);
  const expired = await fetch(short.url, { headers: { Range: "bytes=0-9" } });
  check("an expired link is refused", expired.status === 403, `HTTP ${expired.status}`);

  // 6. clean up
  await video.remove(up.providerRef);
  await video.remove(up.providerRef); // twice: must not throw
  check(
    "remove works and is repeatable; the file is gone",
    JSON.stringify(await video.markReady(up.providerRef)) === JSON.stringify({ ok: false, reason: "not_found" }),
  );
}

main()
  .catch((err) => {
    console.error("\nvideo:check crashed:", err instanceof Error ? `${err.name}: ${err.message}` : err);
    results.push({ name: "script completed", ok: false, detail: "crashed" });
  })
  .finally(() => {
    const failed = results.filter((r) => !r.ok).length;
    console.log(`\n${results.length - failed} passed, ${failed} failed`);
    process.exit(failed ? 1 : 0);
  });

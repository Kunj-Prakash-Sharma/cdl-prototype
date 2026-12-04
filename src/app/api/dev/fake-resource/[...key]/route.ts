import { env } from "@/lib/env";
import { attachmentDisposition } from "@/integrations/storage/types";

// Dev-only stand-ins for the storage links (the fake storage adapter points here). PUT reads and discards the body so
// the browser's upload and its progress bar behave like a real one; GET returns a tiny placeholder file as a download (or, with `?view=1`, a tiny image shown inline).
// 404 anywhere else.
const enabled = () => env.STORAGE_PROVIDER === "fake" && env.NODE_ENV !== "production";

export async function PUT(request: Request) {
  if (!enabled()) return new Response(null, { status: 404 });
  await request.arrayBuffer();
  return new Response(null, { status: 200 });
}

// A 1x1 navy PNG: what a fake "view" link shows (the page stretches it, so a cover looks like a solid colour).
const PLACEHOLDER_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);

export async function GET(request: Request) {
  if (!enabled()) return new Response(null, { status: 404 });
  if (new URL(request.url).searchParams.has("view")) {
    return new Response(PLACEHOLDER_PNG, { headers: { "Content-Type": "image/png", "Content-Disposition": "inline" } });
  }
  const name = new URL(request.url).searchParams.get("name") ?? "resource.txt";
  return new Response("Placeholder file from the fake storage (development only).\n", {
    headers: { "Content-Type": "text/plain", "Content-Disposition": attachmentDisposition(name) },
  });
}

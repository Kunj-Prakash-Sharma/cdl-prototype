"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { completeVideoUploadAction, startVideoUploadAction } from "@/modules/catalog/actions";
import type { CatalogErrorCode } from "@/modules/catalog/types";

// Browser upload of one MP4 (docs/specs/video.md, D95): ask the server for a one-hour upload link, PUT the file straight
// to storage (XHR, because fetch cannot report upload progress), then tell the server it is done so it can check the
// file. The file never passes through our server. The limits repeat the server's; the server is the one that enforces.

const MAX_BYTES = 2_147_483_648; // 2 GB, same as the server limit
const MAX_ATTEMPTS = 3; // a failed or dropped PUT is retried on the same link (it lives an hour)

const ERROR_TEXT: Partial<Record<CatalogErrorCode, string>> = {
  invalid_input: "That file cannot be used. Choose an MP4 of 2 GB or less.",
  not_found: "This lesson no longer exists. Refresh the page.",
  upload_failed: "The file did not arrive intact. Try uploading again.",
  invalid_state: "This upload was already finished. Refresh the page.",
  unavailable: "Something went wrong on our side. Try again in a moment.",
};

/** The video's length, read by the browser. `null` when it cannot (for example a codec this browser cannot play). */
function readDuration(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const probe = document.createElement("video");
    const done = (value: number | null) => {
      URL.revokeObjectURL(url);
      resolve(value);
    };
    probe.preload = "metadata";
    probe.onloadedmetadata = () =>
      done(Number.isFinite(probe.duration) ? Math.max(1, Math.round(probe.duration)) : null);
    probe.onerror = () => done(null);
    probe.src = url;
  });
}

function putWithProgress(url: string, file: File, onProgress: (fraction: number) => void, signal: AbortSignal) {
  return new Promise<boolean>((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", url);
    xhr.setRequestHeader("Content-Type", "video/mp4");
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300);
    xhr.onerror = () => resolve(false);
    xhr.onabort = () => resolve(false);
    signal.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(file);
  });
}

type Phase =
  | { kind: "idle" }
  | { kind: "working"; step: "checking" | "uploading" | "verifying"; fraction: number; attempt: number }
  | { kind: "done"; fastStart: boolean }
  | { kind: "error"; message: string };

export function VideoUploader({ lessonId, hasVideo }: { lessonId: string; hasVideo: boolean }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });

  async function upload(file: File) {
    if (file.type !== "video/mp4" && !file.name.toLowerCase().endsWith(".mp4")) {
      return setPhase({ kind: "error", message: "Choose an MP4 file (H.264 video with AAC audio)." });
    }
    if (file.size === 0 || file.size > MAX_BYTES) {
      return setPhase({ kind: "error", message: "The file must be larger than 0 and at most 2 GB." });
    }
    setPhase({ kind: "working", step: "checking", fraction: 0, attempt: 1 });
    const durationSec = await readDuration(file);
    if (durationSec === null) {
      return setPhase({
        kind: "error",
        message: "This browser could not read the video's length. Check the file plays, then try again.",
      });
    }

    const start = await startVideoUploadAction({ lessonId, sizeBytes: file.size });
    if (!start.ok) return setPhase({ kind: "error", message: ERROR_TEXT[start.code] ?? ERROR_TEXT.unavailable! });

    const controller = new AbortController();
    abort.current = controller;
    let sent = false;
    for (let attempt = 1; attempt <= MAX_ATTEMPTS && !sent && !controller.signal.aborted; attempt++) {
      setPhase({ kind: "working", step: "uploading", fraction: 0, attempt });
      sent = await putWithProgress(
        start.uploadUrl,
        file,
        (fraction) => setPhase({ kind: "working", step: "uploading", fraction, attempt }),
        controller.signal,
      );
      if (!sent && attempt < MAX_ATTEMPTS && !controller.signal.aborted) {
        await new Promise((r) => setTimeout(r, 1500 * attempt)); // short back-off before trying again
      }
    }
    abort.current = null;
    if (controller.signal.aborted) return setPhase({ kind: "idle" });
    if (!sent) {
      return setPhase({ kind: "error", message: "The upload did not go through. Check the connection and try again." });
    }

    setPhase({ kind: "working", step: "verifying", fraction: 1, attempt: 1 });
    const done = await completeVideoUploadAction({ videoId: start.videoId, durationSec });
    if (!done.ok) return setPhase({ kind: "error", message: ERROR_TEXT[done.code] ?? ERROR_TEXT.unavailable! });
    setPhase({ kind: "done", fastStart: done.fastStart });
    router.refresh();
  }

  const working = phase.kind === "working";
  return (
    <div className="flex flex-col gap-2" data-testid="video-uploader">
      <input
        ref={input}
        type="file"
        accept="video/mp4"
        className="sr-only"
        aria-label="Choose an MP4 file"
        data-testid="video-file-input"
        tabIndex={-1}
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = ""; // choosing the same file again must still fire
          if (file) void upload(file);
        }}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" variant="secondary" disabled={working} onClick={() => input.current?.click()}>
          <Upload className="size-4" aria-hidden /> {hasVideo ? "Replace video" : "Upload video"}
        </Button>
        {working && phase.step === "uploading" && (
          <Button size="sm" variant="ghost" onClick={() => abort.current?.abort()}>
            Cancel
          </Button>
        )}
      </div>

      {phase.kind === "working" && (
        <div aria-live="polite" data-testid="upload-progress">
          {phase.step === "uploading" ? (
            <>
              <div
                className="h-2 w-full max-w-xs overflow-hidden rounded-full bg-brand-100"
                role="progressbar"
                aria-label="Upload progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(phase.fraction * 100)}
              >
                <div
                  className="h-full rounded-full bg-brand-600 transition-[width]"
                  style={{ width: `${phase.fraction * 100}%` }}
                />
              </div>
              <p className="mt-1 text-xs text-slate-600">
                Uploading {Math.round(phase.fraction * 100)}%
                {phase.attempt > 1 ? ` (try ${phase.attempt} of ${MAX_ATTEMPTS})` : ""}
              </p>
            </>
          ) : (
            <p className="text-xs text-slate-600">
              {phase.step === "checking" ? "Reading the video…" : "Checking the file…"}
            </p>
          )}
        </div>
      )}
      {phase.kind === "done" && (
        <p role="status" className="text-xs font-medium text-success" data-testid="upload-done">
          Uploaded and checked.
          {!phase.fastStart && " Warning: this file is not fast-start, so it may be slow to begin playing."}
        </p>
      )}
      {phase.kind === "error" && (
        <p role="alert" className="text-xs font-medium text-red-600" data-testid="upload-error">
          {phase.message}
        </p>
      )}
    </div>
  );
}

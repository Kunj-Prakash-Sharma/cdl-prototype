"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { cn, formatBytes, formatClock, formatDate } from "@/lib/format";
import { listVideoHistoryAction, makeVideoLiveAction, previewVideoAction } from "@/modules/catalog/actions";
import type { VideoHistoryEntry } from "@/modules/catalog/types";
import { ConfirmDialog } from "./confirm-dialog";
import { ERROR_TEXT } from "./lesson-errors";
import { LessonThumb } from "./lesson-thumb";

// The "Previous versions" dialog (docs/specs/admin-redesign.md, section 3.3). Every upload of one lesson with a preview
// player, so an admin can watch the live video or an older one (only the admin sees the preview), and make a previous
// one live again. There is no manual delete: previous videos erase themselves 7 days after they were replaced.

const LABEL: Record<VideoHistoryEntry["status"], string> = {
  live: "Live now",
  previous: "Previous",
  expired: "Expired · file removed",
};
const TONE: Record<VideoHistoryEntry["status"], string> = {
  live: "bg-success-50 text-success",
  previous: "bg-sun-100 text-sun-700",
  expired: "bg-mist text-body",
};

export function VideoVersionsDialog({
  open,
  onClose,
  lessonId,
  lessonTitle,
}: {
  open: boolean;
  onClose: () => void;
  lessonId: string;
  lessonTitle: string;
}) {
  return (
    <Modal open={open} onClose={onClose} label="Video versions" size="lg">
      {/* Mounted per open: every open starts by loading the saved history and previewing the live video. */}
      {open && <VersionsBody lessonId={lessonId} lessonTitle={lessonTitle} onClose={onClose} />}
    </Modal>
  );
}

type History = { kind: "loading" } | { kind: "error" } | { kind: "ready"; versions: VideoHistoryEntry[] };
type Preview =
  | { kind: "none" }
  | { kind: "loading"; id: string }
  | { kind: "ready"; id: string; url: string }
  | { kind: "error"; id: string; message: string };

function VersionsBody({
  lessonId,
  lessonTitle,
  onClose,
}: {
  lessonId: string;
  lessonTitle: string;
  onClose: () => void;
}) {
  const router = useRouter();
  const [history, setHistory] = useState<History>({ kind: "loading" });
  const [preview, setPreview] = useState<Preview>({ kind: "none" });
  const [reloads, setReloads] = useState(0);
  const [target, setTarget] = useState<VideoHistoryEntry | null>(null);
  const firstLoad = useRef(true);

  async function startPreview(id: string) {
    setPreview({ kind: "loading", id });
    try {
      const result = await previewVideoAction({ videoId: id });
      setPreview(
        result.ok
          ? { kind: "ready", id, url: result.url }
          : { kind: "error", id, message: ERROR_TEXT[result.code] ?? ERROR_TEXT.unavailable! },
      );
    } catch {
      setPreview({ kind: "error", id, message: ERROR_TEXT.unavailable! });
    }
  }

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const result = await listVideoHistoryAction({ lessonId }).catch(() => null);
      if (cancelled) return;
      if (!result?.ok) return setHistory({ kind: "error" });
      setHistory({ kind: "ready", versions: result.versions });
      if (firstLoad.current) {
        firstLoad.current = false;
        const live = result.versions.find((v) => v.status === "live");
        if (live) void startPreview(live.id);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [lessonId, reloads]);

  const versions = history.kind === "ready" ? history.versions : [];
  const previewed = preview.kind === "none" ? undefined : versions.find((v) => v.id === preview.id);

  return (
    <div className="flex flex-col gap-5 p-6 pr-14 sm:p-7 sm:pr-16" data-testid="video-versions-dialog">
      <div>
        <h2 className="font-display text-2xl font-medium text-ink">
          Video <span className="text-brand-600">versions</span>
        </h2>
        <p className="mt-1 text-sm text-muted">{lessonTitle}</p>
      </div>

      {history.kind === "loading" && <p className="text-sm text-muted">Loading versions…</p>}
      {history.kind === "error" && (
        <p role="alert" className="text-sm font-medium text-danger">
          Could not load the versions. Close this and open it again.
        </p>
      )}

      {history.kind === "ready" && (
        <>
          <div className="flex flex-col gap-2">
            <div className="grid aspect-video max-h-[330px] w-full place-items-center overflow-hidden rounded-2xl bg-brand-950">
              {preview.kind === "ready" ? (
                <video
                  key={preview.url}
                  src={preview.url}
                  controls
                  preload="metadata"
                  className="size-full"
                  data-testid="version-player"
                />
              ) : preview.kind === "error" ? (
                <p role="alert" className="px-6 text-center text-sm font-medium text-sun-300">
                  {preview.message}
                </p>
              ) : (
                <p className="text-sm text-brand-200">
                  {preview.kind === "loading" ? "Getting the preview…" : "Choose Preview on a version to watch it."}
                </p>
              )}
            </div>
            {previewed && (
              <p className="text-sm text-muted" data-testid="version-previewing">
                Previewing: {formatDate(previewed.uploadedAt)} version. Only you can see this preview; learners still
                see the live video.
              </p>
            )}
          </div>

          <ul className="flex flex-col gap-2" aria-label="Video versions" data-testid="video-versions">
            {versions.map((v) => (
              <li
                key={v.id}
                className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl bg-mist p-2 pr-3"
                data-testid="video-version"
                data-status={v.status}
              >
                <LessonThumb
                  url={v.thumbnailUrl}
                  hasVideo={v.status !== "expired"}
                  fileRemoved={v.status === "expired"}
                  durationSec={v.status === "expired" ? null : v.durationSec}
                  className="w-36"
                />
                <div className="min-w-0 flex-[1_1_12rem] text-sm">
                  <p className="font-semibold text-ink">{formatDate(v.uploadedAt)}</p>
                  <p className="text-muted">
                    {v.durationSec ? formatClock(v.durationSec) : "Length unknown"}
                    {v.sizeBytes ? ` · ${formatBytes(v.sizeBytes)}` : ""}
                  </p>
                  <p className={cn("mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-bold", TONE[v.status])}>
                    {LABEL[v.status]}
                    {v.status === "previous" && v.restorableUntil
                      ? ` · restorable until ${formatDate(v.restorableUntil)}`
                      : ""}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {v.status !== "expired" &&
                    (preview.kind !== "none" && preview.id === v.id ? (
                      <span className="px-3 text-sm font-semibold text-brand-700">Previewing</span>
                    ) : (
                      <Button size="sm" variant="secondary" onClick={() => void startPreview(v.id)}>
                        Preview
                      </Button>
                    ))}
                  {v.status === "previous" && (
                    <Button size="sm" onClick={() => setTarget(v)}>
                      Make this the live video
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>

          <p className="text-sm text-muted">
            Making a version live swaps it with the current one, which stays here for 7 days. Replaced videos are erased
            automatically 7 days after they were replaced, so there is nothing to delete by hand.
          </p>
        </>
      )}

      <div className="flex justify-end">
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      </div>

      <ConfirmDialog
        open={target !== null}
        onClose={() => setTarget(null)}
        title="Make this the live video?"
        confirmLabel="Make this the live video"
        onConfirm={async () => {
          if (!target) return null;
          const result = await makeVideoLiveAction({ videoId: target.id });
          if (!result.ok) return ERROR_TEXT[result.code] ?? ERROR_TEXT.unavailable!;
          setReloads((n) => n + 1);
          router.refresh();
          return null;
        }}
      >
        <p>
          Learners will see this video from now on. The current one stays in history for 7 days, so you can switch back.
        </p>
      </ConfirmDialog>
    </div>
  );
}

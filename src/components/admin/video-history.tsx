"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { cn, formatBytes, formatClock, formatDate } from "@/lib/format";
import { listVideoHistoryAction, makeVideoLiveAction } from "@/modules/catalog/actions";
import type { VideoHistoryEntry } from "@/modules/catalog/types";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "./confirm-dialog";
import { ERROR_TEXT } from "./lesson-errors";

type State = { kind: "loading" } | { kind: "error" } | { kind: "ready"; versions: VideoHistoryEntry[] };

const LABEL: Record<VideoHistoryEntry["status"], string> = {
  live: "Live now",
  previous: "Previous",
  expired: "Expired · file removed",
};
const TONE: Record<VideoHistoryEntry["status"], string> = {
  live: "bg-success-50 text-success",
  previous: "bg-sun-100 text-sun-700",
  expired: "bg-slate-100 text-slate-700",
};

/**
 * Every upload of a lesson, newest first. A Previous video can be made live again (a swap: the current one stays in
 * history, so nothing is lost); an Expired one cannot, its file is gone. Loaded when the list opens.
 */
export function VideoHistoryList({ lessonId }: { lessonId: string }) {
  const router = useRouter();
  const [state, setState] = useState<State>({ kind: "loading" });
  const [reloads, setReloads] = useState(0);
  const [target, setTarget] = useState<VideoHistoryEntry | null>(null);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const result = await listVideoHistoryAction({ lessonId }).catch(() => null);
      if (cancelled) return;
      setState(result?.ok ? { kind: "ready", versions: result.versions } : { kind: "error" });
    })();
    return () => {
      cancelled = true;
    };
  }, [lessonId, reloads]);

  if (state.kind === "loading") return <p className="mt-3 text-sm text-muted">Loading history…</p>;
  if (state.kind === "error") {
    return (
      <p role="alert" className="mt-3 text-sm font-medium text-danger">
        Could not load the video history. Close it and open it again.
      </p>
    );
  }

  return (
    <>
      <ul className="mt-3 flex flex-col gap-2" aria-label="Video history" data-testid="video-history">
        {state.versions.map((v) => (
          <li
            key={v.id}
            className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-mist py-2 pr-2 pl-4 text-sm"
            data-testid="video-version"
            data-status={v.status}
          >
            <span className="min-w-0 flex-[1_1_14rem]">
              <span className="font-semibold text-ink">{formatDate(v.uploadedAt)}</span>
              <span className="text-muted">
                {v.durationSec ? ` · ${formatClock(v.durationSec)}` : ""}
                {v.sizeBytes ? ` · ${formatBytes(v.sizeBytes)}` : ""}
              </span>
              <br />
              <span className={cn("mt-1 inline-block rounded-full px-2 py-0.5 text-xs font-bold", TONE[v.status])}>
                {LABEL[v.status]}
                {v.status === "previous" && v.restorableUntil
                  ? ` · restorable until ${formatDate(v.restorableUntil)}`
                  : ""}
              </span>
            </span>
            {v.status === "previous" && (
              <Button size="sm" variant="secondary" onClick={() => setTarget(v)}>
                Make this the live video
              </Button>
            )}
          </li>
        ))}
      </ul>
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
    </>
  );
}

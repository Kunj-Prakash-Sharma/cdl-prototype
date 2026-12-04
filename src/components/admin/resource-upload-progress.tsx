"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Check, LoaderCircle, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatBytes } from "@/lib/format";
import { uploadResourceFile, type ResourceAttempt } from "./upload-client";

type Task = { file: File; status: "queued" | "uploading" | "done" | "failed"; fraction: number; message?: string };

/**
 * Shown after the lesson is saved: uploads the chosen files one by one with a progress line each. The lesson is already
 * saved, so a file that fails never loses anything: it shows what went wrong with a Retry, the other files carry on.
 * When every file is done the dialog closes by itself.
 */
export function ResourceUploadProgress({
  lessonId,
  files,
  onBusyChange,
  onDone,
}: {
  lessonId: string;
  files: File[];
  onBusyChange: (busy: boolean) => void;
  onDone: () => void;
}) {
  const router = useRouter();
  const [tasks, setTasks] = useState<Task[]>(() => files.map((file) => ({ file, status: "queued", fraction: 0 })));
  const attempts = useRef(new Map<number, ResourceAttempt>());
  const started = useRef(false);
  const results = useRef<boolean[]>(files.map(() => false));

  const patch = (i: number, change: Partial<Task>) =>
    setTasks((all) => all.map((t, at) => (at === i ? { ...t, ...change } : t)));

  async function runTask(i: number) {
    patch(i, { status: "uploading", fraction: 0, message: undefined });
    const result = await uploadResourceFile({
      lessonId,
      file: files[i]!,
      attempt: attempts.current.get(i),
      onProgress: (fraction) => patch(i, { fraction }),
    });
    if (result.ok) {
      attempts.current.delete(i);
      results.current[i] = true;
      patch(i, { status: "done", fraction: 1 });
    } else {
      if (result.attempt) attempts.current.set(i, result.attempt);
      else attempts.current.delete(i); // a fresh row will be started on retry
      patch(i, { status: "failed", message: result.message });
    }
  }

  async function finishIfAllDone() {
    onBusyChange(false);
    router.refresh();
    if (results.current.every(Boolean)) onDone();
  }

  useEffect(() => {
    if (started.current) return; // React runs effects twice in development: upload once
    started.current = true;
    onBusyChange(true);
    void (async () => {
      for (let i = 0; i < files.length; i++) await runTask(i);
      await finishIfAllDone();
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs once, when the view opens
  }, []);

  async function retry(i: number) {
    onBusyChange(true);
    await runTask(i);
    await finishIfAllDone();
  }

  const running = tasks.some((t) => t.status === "uploading" || t.status === "queued");
  const failed = tasks.filter((t) => t.status === "failed").length;

  return (
    <div className="flex flex-col gap-4 p-6 pr-14 sm:p-7 sm:pr-16" data-testid="resource-upload-progress">
      <h2 className="text-xl font-extrabold text-ink">Uploading files</h2>
      <p className="text-sm text-body" aria-live="polite">
        {running
          ? "The lesson is saved. Keep this window open until the files are uploaded."
          : failed > 0
            ? `The lesson is saved. ${failed} ${failed === 1 ? "file" : "files"} did not upload: retry, or press Done and remove it from the lesson later.`
            : "All files uploaded."}
      </p>
      <ul className="flex flex-col gap-3">
        {tasks.map((task, i) => (
          <li key={`${task.file.name}-${task.file.size}`} className="rounded-2xl bg-mist p-3" data-status={task.status}>
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="min-w-0 truncate font-semibold text-ink">
                {task.file.name} <span className="font-normal text-muted">· {formatBytes(task.file.size)}</span>
              </span>
              {task.status === "done" && (
                <span className="inline-flex items-center gap-1 font-semibold text-success">
                  <Check className="size-4" aria-hidden /> Uploaded
                </span>
              )}
              {task.status === "uploading" && (
                <LoaderCircle className="size-4 shrink-0 animate-spin text-brand-600" aria-hidden />
              )}
              {task.status === "queued" && <span className="text-muted">Waiting</span>}
            </div>
            {(task.status === "uploading" || task.status === "queued") && (
              <div
                className="mt-2 h-2 w-full overflow-hidden rounded-full bg-brand-100"
                role="progressbar"
                aria-label={`Upload progress for ${task.file.name}`}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(task.fraction * 100)}
              >
                <div
                  className="h-full rounded-full bg-brand-600 transition-[width]"
                  style={{ width: `${task.fraction * 100}%` }}
                />
              </div>
            )}
            {task.status === "failed" && (
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                <p role="alert" className="text-sm font-medium text-danger">
                  {task.message}
                </p>
                <Button size="sm" variant="secondary" disabled={running} onClick={() => void retry(i)}>
                  <RotateCw className="size-4" aria-hidden /> Retry
                </Button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <div className="flex justify-end">
        <Button onClick={onDone} disabled={running}>
          Done
        </Button>
      </div>
    </div>
  );
}

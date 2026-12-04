"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn, formatDate } from "@/lib/format";
import { deleteLessonForeverAction, restoreLessonAction } from "@/modules/catalog/actions";
import type { TrashedLessonView } from "@/modules/catalog/types";
import { ConfirmDialog } from "./confirm-dialog";
import { daysUntil, eraseLabel, isSoon } from "./erase-days";
import { ERROR_TEXT } from "./lesson-errors";
import { LessonThumb } from "./lesson-thumb";
import { useRun } from "./use-run";

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/**
 * Removed lessons (docs/specs/admin-redesign.md, section 3.2): kept 30 days, then erased. Restore puts a lesson back
 * exactly as it was; Delete permanently needs the title typed. A lesson erasing within 3 days is outlined amber.
 */
export function TrashView({ lessons, nowIso }: { lessons: TrashedLessonView[]; nowIso: string }) {
  if (lessons.length === 0) {
    return <p className="text-body">Trash is empty. A lesson you remove stays here for 30 days before it is erased.</p>;
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-3xl text-body">
        Removed lessons are hidden from learners. Restore puts a lesson back exactly where it was, with its video, files
        and learners&apos; progress. After the erase date it is gone for good.
      </p>
      <ul className="flex flex-col gap-3" aria-label="Removed lessons">
        {lessons.map((lesson) => (
          <TrashRow key={lesson.id} lesson={lesson} nowIso={nowIso} />
        ))}
      </ul>
    </div>
  );
}

function TrashRow({ lesson, nowIso }: { lesson: TrashedLessonView; nowIso: string }) {
  const router = useRouter();
  const { run, pending, error } = useRun();
  const [deleting, setDeleting] = useState(false);
  const days = daysUntil(lesson.eraseOn, nowIso);
  const soon = isSoon(days);

  return (
    <li
      className={cn("rounded-[20px] bg-white p-4 shadow-soft ring-1", soon ? "ring-2 ring-sun-500" : "ring-line")}
      data-testid="trash-lesson"
      data-soon={soon ? "true" : "false"}
    >
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
        <LessonThumb url={lesson.thumbnailUrl} hasVideo={lesson.videoCount > 0} dim className="w-44 shrink-0" />
        <div className="min-w-0 flex-[1_1_14rem]">
          <h2
            className="font-display text-lg leading-snug font-medium break-words text-ink"
            data-testid="trash-lesson-title"
          >
            {lesson.title}
          </h2>
          <p className="mt-1 text-sm text-muted">
            Removed {formatDate(lesson.deletedAt)} · {plural(lesson.videoCount, "video")} ·{" "}
            {plural(lesson.fileCount, "file")}
          </p>
          <p
            className={cn(
              "mt-2 inline-block rounded-full px-3 py-1 text-xs font-bold",
              soon ? "bg-sun-100 text-sun-700" : "bg-mist text-body",
            )}
            data-testid="trash-erase-pill"
          >
            {eraseLabel(days)} · {formatDate(lesson.eraseOn)}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Button
            size="sm"
            disabled={pending}
            onClick={() => void run(() => restoreLessonAction({ lessonId: lesson.id }))}
            aria-label={`Restore ${lesson.title}`}
          >
            <RotateCcw className="size-4" aria-hidden /> Restore
          </Button>
          <button
            type="button"
            onClick={() => setDeleting(true)}
            aria-label={`Delete ${lesson.title} permanently`}
            className="inline-flex min-h-11 cursor-pointer items-center px-3 text-sm font-bold text-danger hover:underline"
          >
            Delete permanently
          </button>
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-danger">
          {error}
        </p>
      )}
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        title="Delete permanently?"
        confirmLabel="Delete permanently"
        danger
        confirmText={lesson.title}
        onConfirm={async () => {
          const result = await deleteLessonForeverAction({ lessonId: lesson.id });
          if (!result.ok) return ERROR_TEXT[result.code] ?? ERROR_TEXT.unavailable!;
          router.refresh();
          return null;
        }}
      >
        <p>
          This erases <strong>{lesson.title}</strong> with its videos, files and learners&apos; saved progress. It
          cannot be undone from the app.
        </p>
        {lesson.progressLearners > 0 && (
          <p className="mt-2 font-semibold text-danger" data-testid="delete-learner-count">
            {lesson.progressLearners} {lesson.progressLearners === 1 ? "learner has" : "learners have"} saved progress
            on this lesson. It is erased for good.
          </p>
        )}
      </ConfirmDialog>
    </li>
  );
}

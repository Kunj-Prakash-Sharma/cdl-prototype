"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { deleteLessonForeverAction } from "@/modules/catalog/actions";
import { restoreLessonAction } from "@/modules/catalog/actions";
import type { TrashedLessonView } from "@/modules/catalog/types";
import { ConfirmDialog } from "./confirm-dialog";
import { ERROR_TEXT } from "./lesson-errors";
import { useRun } from "./use-run";

/** Removed lessons: kept 30 days, then erased. Restore puts a lesson back exactly as it was; Delete permanently needs the title typed. */
export function TrashView({ lessons }: { lessons: TrashedLessonView[] }) {
  if (lessons.length === 0) {
    return <p className="text-body">Trash is empty. A lesson you remove stays here for 30 days before it is erased.</p>;
  }
  return (
    <div className="flex flex-col gap-4">
      <p className="text-body">Removed lessons are hidden from learners. They are erased for good on the date shown.</p>
      <ul className="flex flex-col gap-3" aria-label="Removed lessons">
        {lessons.map((lesson) => (
          <TrashRow key={lesson.id} lesson={lesson} />
        ))}
      </ul>
    </div>
  );
}

function TrashRow({ lesson }: { lesson: TrashedLessonView }) {
  const router = useRouter();
  const { run, pending, error } = useRun();
  const [deleting, setDeleting] = useState(false);

  return (
    <li className="rounded-3xl bg-white p-5 shadow-soft ring-1 ring-slate-200/80" data-testid="trash-lesson">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-[1_1_14rem]">
          <h2 className="text-lg leading-snug font-bold break-words text-ink" data-testid="trash-lesson-title">
            {lesson.title}
          </h2>
          <p className="mt-1 text-sm text-muted">
            Removed {formatDate(lesson.deletedAt)} · Erased on {formatDate(lesson.eraseOn)}
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Button
            size="sm"
            disabled={pending}
            onClick={() => void run(() => restoreLessonAction({ lessonId: lesson.id }))}
            aria-label={`Restore ${lesson.title}`}
          >
            <RotateCcw className="size-4" aria-hidden /> Restore
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => setDeleting(true)}
            aria-label={`Delete ${lesson.title} permanently`}
          >
            <Trash2 className="size-4" aria-hidden /> Delete permanently
          </Button>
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
      </ConfirmDialog>
    </li>
  );
}

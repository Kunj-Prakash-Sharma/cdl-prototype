"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn, formatClock } from "@/lib/format";
import {
  moveLessonAction,
  removeLessonAction,
  setPublishedAction,
  updateLessonAction,
} from "@/modules/catalog/actions";
import type { VocabularyEntry } from "@/modules/catalog/skills";
import type { CatalogResult, LessonView, ResourceView } from "@/modules/catalog/types";
import { ConfirmDialog } from "./confirm-dialog";
import { ERROR_TEXT } from "./lesson-errors";
import { LessonDialog } from "./lesson-dialog";
import { ResourceList } from "./resource-list";
import { VideoUploader } from "./video-uploader";

// Interactive parts of the admin lessons page. The page is a server component; each action reloads it afterwards,
// so what shows is always what is saved. Every action calls requireAdmin() on the server.

/** Runs one admin action, then reloads the page data. Returns the error text, or null on success. */
function useRun() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(action: () => Promise<CatalogResult<object>>): Promise<boolean> {
    setPending(true);
    setError(null);
    try {
      const result = await action();
      if (result.ok) {
        router.refresh();
        return true;
      }
      setError(ERROR_TEXT[result.code] ?? ERROR_TEXT.unavailable!);
    } catch {
      setError(ERROR_TEXT.unavailable!);
    } finally {
      setPending(false);
    }
    return false;
  }
  return { run, pending, error };
}

const VIDEO_BADGE: Record<LessonView["videoState"], { label: string; tone: string }> = {
  none: { label: "No video", tone: "bg-slate-100 text-slate-700 ring-slate-200" },
  uploading: { label: "Uploading", tone: "bg-sun-100 text-sun-700 ring-sun-200" },
  ready: { label: "Video ready", tone: "bg-success-50 text-success ring-success/20" },
  failed: { label: "Upload failed", tone: "bg-red-50 text-red-700 ring-red-200" },
};

const pill = "inline-flex items-center rounded-full px-2.5 py-1 text-xs font-bold ring-1";

export function LessonCard({
  lesson,
  isFirst,
  isLast,
  vocabulary,
  resources,
}: {
  lesson: LessonView;
  isFirst: boolean;
  isLast: boolean;
  vocabulary: VocabularyEntry[];
  resources: ResourceView[];
}) {
  const { run, pending, error } = useRun();
  const [editOpen, setEditOpen] = useState(false);
  const [removing, setRemoving] = useState(false);
  const router = useRouter();
  const badge = VIDEO_BADGE[lesson.videoState];

  return (
    <li
      className="rounded-3xl bg-white p-5 shadow-soft ring-1 ring-slate-200/80"
      data-testid="admin-lesson"
      data-position={lesson.position}
    >
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 flex-[1_1_14rem] items-start gap-3">
          <span
            aria-hidden
            className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-full bg-brand-50 text-sm font-bold text-brand-700"
          >
            {lesson.position}
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="text-lg leading-snug font-bold text-ink" data-testid="admin-lesson-title">
              {lesson.title}
            </h2>
            {lesson.description && (
              <p
                className="mt-1 line-clamp-2 text-sm whitespace-pre-line text-body"
                data-testid="admin-lesson-description"
              >
                {lesson.description}
              </p>
            )}
            {lesson.skills.length > 0 && (
              <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Skills">
                {lesson.skills.map((skill) => (
                  <li key={skill} className="rounded-full bg-mist px-2.5 py-0.5 text-xs font-semibold text-body">
                    {skill}
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <span
                className={cn(
                  pill,
                  lesson.published
                    ? "bg-brand-50 text-brand-700 ring-brand-200"
                    : "bg-slate-100 text-slate-700 ring-slate-200",
                )}
                data-testid="admin-lesson-published"
              >
                {lesson.published ? "Published" : "Draft"}
              </span>
              <span className={cn(pill, badge.tone)} data-testid="admin-lesson-video">
                {badge.label}
              </span>
              {lesson.isPreview && (
                <span className={cn(pill, "bg-sun-100 text-sun-700 ring-sun-200")}>Free preview</span>
              )}
              {lesson.needsContent && (
                <span
                  className={cn(pill, "bg-sun-100 text-sun-700 ring-sun-200")}
                  data-testid="admin-lesson-needs-content"
                >
                  Needs description and skills
                </span>
              )}
              {lesson.durationSec ? (
                <span className="text-xs text-slate-600">{formatClock(lesson.durationSec)}</span>
              ) : null}
              {lesson.videoState === "ready" && lesson.fastStart === false && (
                <span
                  className={cn(pill, "bg-sun-100 text-sun-700 ring-sun-200")}
                  data-testid="admin-faststart-warning"
                >
                  Not fast-start: may be slow to begin
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1" role="group" aria-label={`Order of ${lesson.title}`}>
          <Button
            size="sm"
            variant="secondary"
            aria-label={`Move ${lesson.title} up`}
            disabled={pending || isFirst}
            onClick={() => void run(() => moveLessonAction({ lessonId: lesson.id, direction: "up" }))}
          >
            <ArrowUp className="size-4" aria-hidden />
          </Button>
          <Button
            size="sm"
            variant="secondary"
            aria-label={`Move ${lesson.title} down`}
            disabled={pending || isLast}
            onClick={() => void run(() => moveLessonAction({ lessonId: lesson.id, direction: "down" }))}
          >
            <ArrowDown className="size-4" aria-hidden />
          </Button>
        </div>
      </div>

      <ResourceList resources={resources} />
      <div className="mt-4 flex flex-wrap items-start justify-between gap-x-6 gap-y-3 border-t border-slate-100 pt-4">
        <VideoUploader lessonId={lesson.id} hasVideo={lesson.videoState === "ready"} />
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700">
            <input
              type="checkbox"
              checked={lesson.isPreview}
              disabled={pending}
              onChange={(e) => void run(() => updateLessonAction({ lessonId: lesson.id, isPreview: e.target.checked }))}
              className="size-5 accent-brand-600"
              data-testid="admin-lesson-preview"
            />
            Free preview
          </label>
          <Button
            size="sm"
            variant={lesson.published ? "secondary" : "primary"}
            disabled={pending}
            onClick={() => void run(() => setPublishedAction({ lessonId: lesson.id, published: !lesson.published }))}
            data-testid="admin-lesson-publish"
          >
            {lesson.published ? "Unpublish" : "Publish"}
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setEditOpen(true)} aria-label={`Edit ${lesson.title}`}>
            <Pencil className="size-4" aria-hidden /> Edit
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setRemoving(true)} aria-label={`Remove ${lesson.title}`}>
            <Trash2 className="size-4" aria-hidden /> Remove
          </Button>
        </div>
      </div>
      {error && (
        <p role="alert" className="mt-3 text-sm font-medium text-red-600" data-testid="admin-lesson-error">
          {error}
        </p>
      )}
      <LessonDialog
        open={editOpen}
        onClose={() => setEditOpen(false)}
        courseSlug={lesson.courseSlug}
        lesson={lesson}
        vocabulary={vocabulary}
        existingResourceCount={resources.length}
      />
      <ConfirmDialog
        open={removing}
        onClose={() => setRemoving(false)}
        title="Remove this lesson?"
        confirmLabel="Remove lesson"
        danger
        onConfirm={async () => {
          const result = await removeLessonAction({ lessonId: lesson.id });
          if (!result.ok) return ERROR_TEXT[result.code] ?? ERROR_TEXT.unavailable!;
          router.refresh();
          return null;
        }}
      >
        <p>
          <strong>{lesson.title}</strong> disappears for learners right away. It stays in Trash for 30 days and can be
          restored until then.
        </p>
      </ConfirmDialog>
    </li>
  );
}

/** The "Add lesson" button; it opens the same dialog as Edit, empty. */
export function AddLessonButton({ courseSlug, vocabulary }: { courseSlug: string; vocabulary: VocabularyEntry[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <Button onClick={() => setOpen(true)}>
        <Plus className="size-4" aria-hidden /> Add lesson
      </Button>
      <LessonDialog open={open} onClose={() => setOpen(false)} courseSlug={courseSlug} vocabulary={vocabulary} />
    </div>
  );
}

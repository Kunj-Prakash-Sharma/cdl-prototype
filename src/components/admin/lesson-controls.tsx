"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowDown, ArrowUp, Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn, formatClock } from "@/lib/format";
import {
  createLessonAction,
  moveLessonAction,
  removeLessonAction,
  setPublishedAction,
  updateLessonAction,
} from "@/modules/catalog/actions";
import type { CatalogErrorCode, CatalogResult, LessonView } from "@/modules/catalog/types";
import { ConfirmDialog } from "./confirm-dialog";
import { VideoUploader } from "./video-uploader";

// Interactive parts of the admin lessons page. The page is a server component; each action reloads it afterwards,
// so what shows is always what is saved. Every action calls requireAdmin() on the server.

const ERROR_TEXT: Partial<Record<CatalogErrorCode, string>> = {
  invalid_input: "Check the value and try again.",
  not_found: "This lesson no longer exists. Refresh the page.",
  no_video: "Upload a video first, then publish.",
  incomplete: "Add a description and at least one skill first.",
  unavailable: "Something went wrong on our side. Try again in a moment.",
};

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

export function LessonCard({ lesson, isFirst, isLast }: { lesson: LessonView; isFirst: boolean; isLast: boolean }) {
  const { run, pending, error } = useRun();
  const [editing, setEditing] = useState(false);
  const [title, setTitle] = useState(lesson.title);
  const [removing, setRemoving] = useState(false);
  const router = useRouter();
  const badge = VIDEO_BADGE[lesson.videoState];

  async function saveTitle() {
    const next = title.trim();
    if (next === lesson.title) return setEditing(false);
    if (await run(() => updateLessonAction({ lessonId: lesson.id, title: next }))) setEditing(false);
  }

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
            {editing ? (
              <form
                className="flex flex-wrap items-center gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  void saveTitle();
                }}
              >
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={120}
                  aria-label="Lesson title"
                  autoFocus
                  className="min-h-11 min-w-0 flex-1 rounded-full border-[1.5px] border-slate-300 bg-white px-4 text-base text-ink outline-none focus:border-brand-600"
                />
                <Button size="sm" disabled={pending || title.trim().length === 0} aria-label="Save title" type="submit">
                  <Check className="size-4" aria-hidden /> Save
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label="Cancel renaming"
                  onClick={() => {
                    setTitle(lesson.title);
                    setEditing(false);
                  }}
                >
                  <X className="size-4" aria-hidden />
                </Button>
              </form>
            ) : (
              <div className="flex items-start gap-2">
                <h2 className="text-lg leading-snug font-bold text-ink" data-testid="admin-lesson-title">
                  {lesson.title}
                </h2>
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  aria-label={`Rename ${lesson.title}`}
                  className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full text-slate-600 hover:bg-slate-100"
                >
                  <Pencil className="size-4" aria-hidden />
                </button>
              </div>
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

/** TEMPORARY minimal form (the Add lesson dialog replaces it, docs/specs/course-content.md): title, description, skills. */
export function AddLessonForm({ courseSlug }: { courseSlug: string }) {
  const { run, pending, error } = useRun();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [skills, setSkills] = useState("");
  const skillList = skills.split(",").map((s) => s.trim()).filter(Boolean);
  const ready = title.trim().length > 0 && description.trim().length >= 20 && skillList.length > 0;
  const field =
    "min-h-11 w-full min-w-0 rounded-2xl border-[1.5px] border-slate-300 bg-white px-4 py-2.5 text-base text-ink outline-none focus:border-brand-600";

  return (
    <form
      className="flex flex-col gap-3 rounded-3xl border border-dashed border-slate-300 p-5"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await run(() => createLessonAction({ courseSlug, title: title.trim(), description: description.trim(), skills: skillList }))) {
          setTitle("");
          setDescription("");
          setSkills("");
        }
      }}
    >
      <p className="text-sm font-bold text-ink">Add a lesson</p>
      <input id="new-lesson-title" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Lesson title" aria-label="Lesson title" className={field} />
      <textarea id="new-lesson-description" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={1000} rows={3} placeholder="Description (at least 20 characters)" aria-label="Description" className={field} />
      <input id="new-lesson-skills" value={skills} onChange={(e) => setSkills(e.target.value)} placeholder="Skills, separated by commas" aria-label="Skills" className={field} />
      <div>
        <Button type="submit" disabled={pending || !ready}>
          <Plus className="size-4" aria-hidden /> Add lesson
        </Button>
      </div>
      <p className="text-xs text-slate-600">It is added at the end as a draft. Upload its video, then publish.</p>
      {error && (
        <p role="alert" className="text-sm font-medium text-red-600">
          {error}
        </p>
      )}
    </form>
  );
}

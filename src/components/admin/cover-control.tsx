"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { ImageIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { removeCoverAction } from "@/modules/catalog/actions";
import { COVER_CONTENT_TYPES, COVER_MAX_BYTES } from "@/modules/catalog/cover-rules";
import type { CourseSummary } from "@/modules/catalog/types";
import { ConfirmDialog } from "./confirm-dialog";
import { COURSE_ERROR_TEXT } from "./course-errors";
import { uploadCoverFile } from "./upload-client";

/**
 * The course's cover image on its admin page (docs/specs/add-course.md, section 3): a preview (or a note that the
 * generated art is used), Choose or Replace, and Remove. The image goes straight to storage; the cover changes only
 * after the server has seen the file, so a failed upload leaves the current cover alone.
 */
export function CoverControl({ course }: { course: CourseSummary }) {
  const router = useRouter();
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null); // 0 to 1 while uploading
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState(false);
  const busy = progress !== null;

  async function choose(file: File | undefined) {
    if (!file) return;
    setError(null);
    setProgress(0);
    const result = await uploadCoverFile({ slug: course.slug, file, onProgress: setProgress });
    setProgress(null);
    if (input.current) input.current.value = ""; // so choosing the same file again still fires
    if (!result.ok) return setError(result.message);
    router.refresh();
  }

  return (
    <section aria-label="Cover image" className="flex flex-col gap-3" data-testid="cover-control">
      <h2 className="text-lg font-extrabold text-ink">Cover image</h2>
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
        <div className="relative aspect-video w-full max-w-60 shrink-0 overflow-hidden rounded-2xl bg-mist ring-1 ring-line">
          {course.coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element -- a short-lived signed storage link: not an optimizable static asset
            <img src={course.coverUrl} alt="" className="size-full object-cover" data-testid="cover-preview" />
          ) : (
            <span className="absolute inset-0 grid place-items-center text-muted">
              <ImageIcon className="size-8" aria-hidden />
            </span>
          )}
        </div>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <p className="text-sm text-muted" data-testid="cover-hint">
            {course.coverUrl
              ? "Shown on the course cards."
              : "No cover yet: the generated artwork is used on the course cards."}{" "}
            PNG, JPG or WebP, up to {COVER_MAX_BYTES / (1024 * 1024)} MB. It is shown cropped to 16:9.
          </p>
          <div className="flex flex-wrap gap-2">
            <input
              ref={input}
              id={inputId}
              type="file"
              accept={COVER_CONTENT_TYPES.join(",")}
              className="sr-only"
              onChange={(e) => void choose(e.target.files?.[0])}
              disabled={busy}
              data-testid="cover-input"
            />
            <Button variant="secondary" disabled={busy} onClick={() => input.current?.click()}>
              <ImageIcon className="size-4" aria-hidden />
              {busy ? "Uploading…" : course.coverUrl ? "Replace image" : "Choose image"}
            </Button>
            {course.coverUrl && (
              <Button variant="ghost" disabled={busy} onClick={() => setRemoving(true)}>
                Remove cover
              </Button>
            )}
          </div>
          {busy && (
            <div
              role="progressbar"
              aria-label="Upload progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round((progress ?? 0) * 100)}
              className="h-2 w-full max-w-60 overflow-hidden rounded-full bg-mist"
            >
              <div className="h-full bg-brand-600" style={{ width: `${Math.round((progress ?? 0) * 100)}%` }} />
            </div>
          )}
          {error && (
            <p role="alert" className="text-sm font-medium text-danger" data-testid="cover-error">
              {error}
            </p>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={removing}
        onClose={() => setRemoving(false)}
        title="Remove the cover?"
        confirmLabel="Remove cover"
        danger
        onConfirm={async () => {
          const result = await removeCoverAction({ slug: course.slug });
          if (!result.ok) return COURSE_ERROR_TEXT[result.code] ?? COURSE_ERROR_TEXT.unavailable!;
          router.refresh();
          return null;
        }}
      >
        <p>
          <strong>{course.title}</strong> goes back to the generated artwork on the course cards. The image file is kept
          for 7 days and then erased.
        </p>
      </ConfirmDialog>
    </section>
  );
}

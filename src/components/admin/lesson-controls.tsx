"use client";

import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { VocabularyEntry } from "@/modules/catalog/skills";
import { LessonDialog } from "./lesson-dialog";

/**
 * An "Add lesson" button that opens the Add lesson dialog (the dialog also takes files). `primary` is the header button,
 * `dashed` is the one at the bottom of the lesson rail. The page shows both, so tests address them by test id.
 */
export function AddLessonButton({
  courseSlug,
  vocabulary,
  variant = "primary",
}: {
  courseSlug: string;
  vocabulary: VocabularyEntry[];
  variant?: "primary" | "dashed";
}) {
  const [open, setOpen] = useState(false);
  return (
    <>
      {variant === "primary" ? (
        <Button onClick={() => setOpen(true)} data-testid="add-lesson">
          <Plus className="size-4" aria-hidden /> Add lesson
        </Button>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          data-testid="add-lesson-rail"
          className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border-[1.5px] border-dashed border-line-strong text-sm font-bold text-brand-700 hover:border-brand-600 hover:bg-brand-50"
        >
          <Plus className="size-4" aria-hidden /> Add lesson
        </button>
      )}
      <LessonDialog open={open} onClose={() => setOpen(false)} courseSlug={courseSlug} vocabulary={vocabulary} />
    </>
  );
}

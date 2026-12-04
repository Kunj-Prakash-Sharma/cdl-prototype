"use client";

import { useState } from "react";
import { FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CourseContentView } from "@/modules/catalog/types";
import { CourseTextDialog } from "./course-text-dialog";

/** Opens the "Course page" dialog: the course description and "What you'll learn" lines. */
export function CourseTextButton({ courseSlug, content }: { courseSlug: string; content: CourseContentView }) {
  const [open, setOpen] = useState(false);
  return (
    <div>
      <Button variant="secondary" onClick={() => setOpen(true)}>
        <FileText className="size-4" aria-hidden /> Edit course page
      </Button>
      <CourseTextDialog open={open} onClose={() => setOpen(false)} courseSlug={courseSlug} content={content} />
    </div>
  );
}

"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import type { VocabularyEntry } from "@/modules/catalog/skills";
import type { CourseSummary, LessonView, ResourceView, TrashedLessonView } from "@/modules/catalog/types";
import { AdminTabs } from "./admin-tabs";
import { isSoon, summariseTrash } from "./erase-days";
import { LessonWorkbench } from "./lesson-workbench";
import { TrashView } from "./trash-view";

/**
 * The amber Trash chip and the two tabs of a course page: Lessons (the workbench) and Trash. The chip jumps to the
 * Trash tab, and is hidden while Trash is empty.
 */
export function CoursePanels({
  course,
  lessons,
  vocabulary,
  resources,
  trashed,
  nowIso,
}: {
  course: CourseSummary;
  lessons: LessonView[];
  vocabulary: VocabularyEntry[];
  resources: ResourceView[];
  trashed: TrashedLessonView[];
  nowIso: string;
}) {
  const [tab, setTab] = useState("lessons");
  const summary = summariseTrash(trashed, nowIso);
  const chipText =
    summary.count === 0
      ? null
      : `Trash: ${summary.count} ${summary.count === 1 ? "lesson" : "lessons"}, ${summary.soonestCount} erased ${
          summary.soonestDays === 0
            ? "today"
            : `in ${summary.soonestDays} ${summary.soonestDays === 1 ? "day" : "days"}`
        }`;

  return (
    <div className="flex flex-col gap-4">
      {chipText && (
        <button
          type="button"
          onClick={() => setTab("trash")}
          data-testid="trash-chip"
          data-soon={isSoon(summary.soonestDays ?? 99) ? "true" : "false"}
          className="inline-flex min-h-11 w-fit cursor-pointer items-center gap-1 rounded-full bg-sun-100 px-4 text-sm font-bold text-sun-700 ring-1 ring-sun-300 hover:bg-sun-200"
        >
          {chipText} <ChevronRight className="size-4" aria-hidden />
        </button>
      )}
      <AdminTabs
        label="Course content"
        value={tab}
        onValueChange={setTab}
        tabs={[
          {
            id: "lessons",
            label: "Lessons",
            panel: (
              <LessonWorkbench
                course={course}
                lessons={lessons}
                vocabulary={vocabulary}
                resources={resources}
                nowIso={nowIso}
              />
            ),
          },
          {
            id: "trash",
            label: "Trash",
            count: trashed.length,
            amber: true,
            panel: <TrashView lessons={trashed} nowIso={nowIso} />,
          },
        ]}
      />
    </div>
  );
}

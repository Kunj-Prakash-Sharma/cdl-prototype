"use client";

import type { ReactNode } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import { cn, formatDateShort } from "@/lib/format";
import type { LessonView } from "@/modules/catalog/types";
import { daysUntil, isSoon } from "./erase-days";
import { LessonThumb } from "./lesson-thumb";

// The left rail of the lesson workbench (docs/specs/admin-redesign.md, section 3.1): one row per lesson with a drag
// handle, thumbnail, title and status. Drag works with a mouse, a finger (on the handle only, so the page still
// scrolls) and the keyboard (Space on the handle, arrows, Space to drop). The up/down buttons in the detail pane stay.

const DOT = { published: "bg-success", draft: "bg-slate-400", needs: "bg-sun-500" } as const;

function statusOf(lesson: LessonView): { text: string; dot: keyof typeof DOT } {
  if (lesson.published) return { text: "Published", dot: "published" };
  return { text: lesson.videoState === "ready" ? "Draft" : "Draft · no video", dot: "draft" };
}

export function LessonRail({
  lessons,
  ordinals,
  selectedId,
  onSelect,
  canDrag,
  onReorder,
  nowIso,
  footer,
}: {
  /** The lessons to show (all of them, or only those that need content). */
  lessons: LessonView[];
  /** Each lesson's place among ALL visible lessons (1 to N), so the number badge stays right while the rail is filtered. */
  ordinals: ReadonlyMap<string, number>;
  selectedId: string | null;
  onSelect: (id: string) => void;
  /** Dragging is off while the list is filtered: a part of the list cannot be put in order. */
  canDrag: boolean;
  onReorder: (orderedIds: string[]) => void;
  nowIso: string;
  footer: ReactNode;
}) {
  const sensors = useSensors(
    // A small distance, so a click on the handle is never mistaken for a drag.
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const ids = lessons.map((l) => l.id);

  function onDragEnd({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    onReorder(arrayMove(ids, from, to));
  }

  return (
    <div className="flex flex-col gap-3">
      <DndContext id="lesson-rail" sensors={sensors} collisionDetection={closestCenter} onDragEnd={onDragEnd}>
        <SortableContext items={ids} strategy={verticalListSortingStrategy}>
          <ol className="flex flex-col gap-1" aria-label="Lessons">
            {lessons.map((lesson) => (
              <RailRow
                key={lesson.id}
                lesson={lesson}
                ordinal={ordinals.get(lesson.id) ?? lesson.position}
                selected={lesson.id === selectedId}
                onSelect={onSelect}
                canDrag={canDrag}
                nowIso={nowIso}
              />
            ))}
          </ol>
        </SortableContext>
      </DndContext>
      {footer}
    </div>
  );
}

function RailRow({
  lesson,
  ordinal,
  selected,
  onSelect,
  canDrag,
  nowIso,
}: {
  lesson: LessonView;
  ordinal: number;
  selected: boolean;
  onSelect: (id: string) => void;
  canDrag: boolean;
  nowIso: string;
}) {
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: lesson.id,
    disabled: !canDrag,
  });
  const status = statusOf(lesson);
  const olderDays = lesson.olderVideoUntil ? daysUntil(lesson.olderVideoUntil, nowIso) : null;

  return (
    <li
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition }}
      className={cn(
        "flex items-center rounded-2xl pr-2 transition-colors",
        selected ? "bg-brand-50 ring-[1.5px] ring-brand-600 ring-inset" : "hover:bg-mist",
        isDragging && "relative z-10 bg-white shadow-lift",
      )}
      data-testid="admin-lesson"
      data-position={lesson.position}
      data-lesson-id={lesson.id}
    >
      {canDrag ? (
        <button
          type="button"
          ref={setActivatorNodeRef}
          {...attributes}
          {...listeners}
          aria-label={`Drag to reorder ${lesson.title}`}
          data-testid="lesson-drag-handle"
          className="grid size-11 shrink-0 cursor-grab touch-none place-items-center rounded-full text-muted hover:text-ink active:cursor-grabbing"
        >
          <GripVertical className="size-4" aria-hidden />
        </button>
      ) : (
        <span className="w-2 shrink-0" aria-hidden />
      )}
      <button
        type="button"
        onClick={() => onSelect(lesson.id)}
        aria-current={selected ? "true" : undefined}
        className="flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 py-2 text-left"
      >
        <LessonThumb
          url={lesson.thumbnailUrl}
          hasVideo={lesson.videoState === "ready"}
          number={ordinal}
          className="w-[88px]"
        />
        <span className="min-w-0 flex-1">
          <span className="block truncate font-display text-sm font-medium text-ink" data-testid="admin-lesson-title">
            {lesson.title}
          </span>
          <span className="mt-0.5 flex items-center gap-1.5 text-xs text-body">
            <span aria-hidden className={cn("size-2 shrink-0 rounded-full", DOT[status.dot])} />
            <span data-testid="admin-lesson-published">{status.text}</span>
          </span>
          {lesson.needsContent && (
            <span className="mt-0.5 flex items-center gap-1.5 text-xs font-semibold text-sun-700">
              <span aria-hidden className={cn("size-2 shrink-0 rounded-full", DOT.needs)} />
              <span data-testid="admin-lesson-needs-content">Needs description and skills</span>
            </span>
          )}
          {lesson.olderVideoUntil && olderDays !== null && (
            <span
              className={cn(
                "mt-1 inline-block rounded-full px-2 py-0.5 text-[11px] font-bold",
                isSoon(olderDays) ? "bg-sun-100 text-sun-700" : "bg-mist text-body",
              )}
              data-testid="admin-lesson-older"
            >
              Older video · until {formatDateShort(lesson.olderVideoUntil)}
            </span>
          )}
        </span>
      </button>
    </li>
  );
}

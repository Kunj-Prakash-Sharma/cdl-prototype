"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { cn } from "@/lib/format";
import { reorderLessonsAction } from "@/modules/catalog/actions";
import type { VocabularyEntry } from "@/modules/catalog/skills";
import type { CourseSummary, LessonView, ResourceView } from "@/modules/catalog/types";
import { ConfirmDialog } from "./confirm-dialog";
import { ERROR_TEXT } from "./lesson-errors";
import { AddLessonButton } from "./lesson-controls";
import { LessonDetail } from "./lesson-detail";
import { LessonRail } from "./lesson-rail";

// The Lessons tab (docs/specs/admin-redesign.md, section 3.1): a rail of lessons on the left, the selected lesson on the
// right. The selected lesson lives in the address (?lesson=<id>) so a refresh or a shared link opens the same lesson.
// Leaving a lesson with unsaved typing asks "Discard changes?" first.

export function LessonWorkbench({
  course,
  lessons,
  vocabulary,
  resources,
  nowIso,
}: {
  course: CourseSummary;
  lessons: LessonView[];
  vocabulary: VocabularyEntry[];
  resources: ResourceView[];
  nowIso: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [selectedId, setSelectedId] = useState<string | null>(() => searchParams.get("lesson"));
  const [needsOnly, setNeedsOnly] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null); // a lesson the admin clicked while the form was dirty
  const [reorderNote, setReorderNote] = useState<string | null>(null);
  const [optimistic, setOptimistic] = useState<{ ids: string[]; baseKey: string } | null>(null);
  const dirty = useRef(false);
  const detail = useRef<HTMLDivElement>(null);

  // Order shown: the server's, unless a drag is waiting for the server to answer (then the dragged order).
  const serverKey = lessons.map((l) => `${l.id}:${l.position}`).join("|");
  const byId = useMemo(() => new Map(lessons.map((l) => [l.id, l])), [lessons]);
  const ordered =
    optimistic && optimistic.baseKey === serverKey ? optimistic.ids.flatMap((id) => byId.get(id) ?? []) : lessons;
  const ordinals = useMemo(() => new Map(ordered.map((l, i) => [l.id, i + 1])), [ordered]);
  const selected = ordered.find((l) => l.id === selectedId) ?? ordered[0] ?? null;
  const needsCount = ordered.filter((l) => l.needsContent).length;
  const filtering = needsOnly && needsCount > 0;
  const shown = filtering ? ordered.filter((l) => l.needsContent) : ordered;

  const select = useCallback((id: string) => {
    setSelectedId(id);
    const url = new URL(window.location.href);
    url.searchParams.set("lesson", id);
    window.history.replaceState(null, "", url);
    // On a phone the detail is below the rail: bring it into view.
    if (window.matchMedia("(max-width: 1023px)").matches) {
      detail.current?.scrollIntoView({ block: "start", behavior: "smooth" });
    }
  }, []);

  function requestSelect(id: string) {
    if (id === selected?.id) return;
    if (dirty.current) setPendingId(id);
    else select(id);
  }

  const onDirtyChange = useCallback((value: boolean) => {
    dirty.current = value;
  }, []);

  // The browser asks before the tab is closed or reloaded with unsaved typing.
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);

  function saveAndNext(fromId: string) {
    const from = ordered.findIndex((l) => l.id === fromId);
    const next = [...ordered.slice(from + 1), ...ordered.slice(0, from)].find((l) => l.needsContent);
    if (next) select(next.id);
  }

  async function reorder(ids: string[]) {
    setOptimistic({ ids, baseKey: serverKey });
    setReorderNote(null);
    try {
      const result = await reorderLessonsAction({ courseSlug: course.slug, orderedIds: ids });
      if (result.ok) return router.refresh();
      setOptimistic(null);
      setReorderNote(
        result.code === "invalid_state"
          ? "The lesson list changed in the meantime, so nothing was moved. It has been reloaded: drag again."
          : (ERROR_TEXT[result.code] ?? ERROR_TEXT.unavailable!),
      );
      router.refresh();
    } catch {
      setOptimistic(null);
      setReorderNote(ERROR_TEXT.unavailable!);
    }
  }

  return (
    <div
      className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[minmax(300px,360px)_minmax(0,1fr)]"
      data-testid="lesson-workbench"
    >
      <aside
        className="flex flex-col gap-3 rounded-[20px] bg-white p-3 shadow-soft ring-1 ring-line"
        aria-label="Lesson list"
      >
        {needsCount > 0 && (
          <button
            type="button"
            aria-pressed={filtering}
            onClick={() => setNeedsOnly((v) => !v)}
            data-testid="needs-content-filter"
            className={cn(
              "inline-flex min-h-11 cursor-pointer items-center justify-between gap-2 rounded-full border-[1.5px] px-4 text-sm font-bold",
              filtering
                ? "border-sun-500 bg-sun-100 text-sun-700"
                : "border-line-strong bg-white text-ink hover:border-brand-600",
            )}
          >
            <span>Needs content</span>
            <span className="rounded-full bg-sun-100 px-2 py-0.5 text-xs text-sun-700">{needsCount}</span>
          </button>
        )}
        {reorderNote && (
          <p
            role="alert"
            className="rounded-2xl bg-red-50 px-3 py-2 text-sm font-medium text-danger"
            data-testid="reorder-note"
          >
            {reorderNote}
          </p>
        )}
        {ordered.length === 0 ? (
          <p className="px-2 py-3 text-sm text-body">No lessons yet. Add the first one.</p>
        ) : (
          <div className="max-h-[26rem] overflow-y-auto lg:max-h-[calc(100dvh-14rem)]">
            <LessonRail
              lessons={shown}
              ordinals={ordinals}
              selectedId={selected?.id ?? null}
              onSelect={requestSelect}
              canDrag={!filtering}
              onReorder={(ids) => void reorder(ids)}
              nowIso={nowIso}
              footer={null}
            />
          </div>
        )}
        <AddLessonButton courseSlug={course.slug} vocabulary={vocabulary} variant="dashed" />
      </aside>

      <div ref={detail} className="min-w-0 scroll-mt-4">
        {selected ? (
          <LessonDetail
            key={selected.id}
            lesson={selected}
            index={ordinals.get(selected.id) ? ordinals.get(selected.id)! - 1 : 0}
            total={ordered.length}
            resources={resources.filter((r) => r.lessonId === selected.id)}
            vocabulary={vocabulary}
            hasOtherNeedsContent={ordered.some((l) => l.needsContent && l.id !== selected.id)}
            onDirtyChange={onDirtyChange}
            onSavedAndNext={saveAndNext}
          />
        ) : (
          <p className="rounded-[20px] bg-white p-6 text-body shadow-soft ring-1 ring-line">
            Pick a lesson on the left, or add the first one.
          </p>
        )}
      </div>

      <ConfirmDialog
        open={pendingId !== null}
        onClose={() => setPendingId(null)}
        title="Discard changes?"
        confirmLabel="Discard changes"
        danger
        onConfirm={async () => {
          if (pendingId) select(pendingId);
          return null;
        }}
      >
        <p>
          You typed changes to <strong>{selected?.title}</strong> that are not saved. If you open another lesson now,
          they are lost.
        </p>
      </ConfirmDialog>
    </div>
  );
}

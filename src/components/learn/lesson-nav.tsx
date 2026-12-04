import { ChevronLeft, ChevronRight, Lock } from "lucide-react";
import { cn } from "@/lib/format";

export type NavTarget = { title: string; locked: boolean } | null;

const side =
  "flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-2xl border-[1.5px] border-line-strong bg-white px-3.5 py-2 text-left shadow-soft transition-colors hover:border-brand-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600 disabled:cursor-default disabled:opacity-45 disabled:hover:border-line-strong";

/**
 * The slim bar directly under the player: previous and next lesson with their titles (ellipsis when long). A missing
 * side (first or last lesson) is shown dimmed. The next side carries a lock when this learner cannot open that lesson.
 */
export function LessonNav({
  previous,
  next,
  onPrevious,
  onNext,
}: {
  previous: NavTarget;
  next: NavTarget;
  onPrevious: () => void;
  onNext: () => void;
}) {
  return (
    <nav aria-label="Lesson navigation" className="flex gap-3" data-testid="lesson-nav">
      <button type="button" className={side} disabled={!previous} onClick={onPrevious} data-testid="nav-previous">
        <ChevronLeft className="size-4 shrink-0" aria-hidden />
        <span className="min-w-0">
          <span className="block text-xs font-bold tracking-[1px] text-muted uppercase">Previous</span>
          <span className="block truncate text-sm font-semibold text-ink">{previous?.title ?? "Start of course"}</span>
        </span>
      </button>
      <button
        type="button"
        className={cn(side, "justify-end text-right")}
        disabled={!next}
        onClick={onNext}
        data-testid="nav-next"
      >
        <span className="min-w-0">
          <span className="block text-xs font-bold tracking-[1px] text-muted uppercase">Next</span>
          <span className="block truncate text-sm font-semibold text-ink">{next?.title ?? "End of course"}</span>
        </span>
        {next?.locked ? (
          <Lock className="size-4 shrink-0" aria-label="Locked" />
        ) : (
          <ChevronRight className="size-4 shrink-0" aria-hidden />
        )}
      </button>
    </nav>
  );
}

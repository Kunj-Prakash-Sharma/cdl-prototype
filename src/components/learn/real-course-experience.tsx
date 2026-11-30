"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { Check, Lock, Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ProgressBar } from "@/components/ui/misc";
import { cn, formatClock, formatPrice } from "@/lib/format";
import type { LessonView, ProgressView } from "@/modules/catalog/types";
import { RealPlayer } from "./real-player";

export type RealCourseInfo = {
  slug: string;
  title: string;
  category: string;
  level: string;
  hours: number;
  price: number;
  listPrice: number;
  description: string;
  outcomes: string[];
  skills: string[];
};

type Props = {
  course: RealCourseInfo;
  lessons: LessonView[];
  loggedIn: boolean;
  owned: boolean;
  progress: Record<string, ProgressView>;
};

/**
 * V5 course page for a REAL course. Lessons, access and progress arrive from the server (nothing here reads the
 * browser-only demo store). "Buy now" is a disabled placeholder until payments exist.
 */
export function RealCourseExperience({ course, lessons, loggedIn, owned, progress }: Props) {
  const [completed, setCompleted] = useState<Set<string>>(
    () =>
      new Set(
        Object.entries(progress)
          .filter(([, p]) => p.completed)
          .map(([id]) => id),
      ),
  );
  // Opens on the first lesson not finished yet (an owner resumes there); everyone else starts at lesson 1.
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const resume = (owned && lessons.find((l) => !completed.has(l.id))) || lessons[0];
  const lesson = lessons.find((l) => l.id === selectedId) ?? resume;
  const index = lesson ? lessons.indexOf(lesson) : -1;
  const firstPreview = lessons.find((l) => l.isPreview) ?? lessons[0];

  const onCompleted = useCallback((id: string) => setCompleted((prev) => new Set(prev).add(id)), []);

  const words = course.title.split(" ");
  const titleHead = words.slice(0, -1).join(" ");
  const titleTail = words[words.length - 1];
  const done = lessons.filter((l) => completed.has(l.id)).length;
  const pct = lessons.length ? done / lessons.length : 0;
  const loginHref = `/login?next=${encodeURIComponent(`/learn/${course.slug}`)}`;

  const buy = (
    <Button disabled className="shrink-0" data-testid="buy-disabled">
      Payments coming soon
    </Button>
  );

  if (!lesson) {
    return (
      <div className="mx-auto max-w-295 px-4.5 py-16 sm:px-6">
        <h1 className="font-display text-3xl font-normal text-ink">{course.title}</h1>
        <p className="mt-3 text-body">Lessons for this course are coming soon.</p>
      </div>
    );
  }

  return (
    <div>
      <section className="bg-paper">
        <div className="mx-auto flex max-w-295 flex-wrap items-end justify-between gap-x-10 gap-y-5 px-4.5 pt-[clamp(22px,3vw,34px)] sm:px-6">
          <div className="min-w-0 flex-[1_1_300px]">
            <nav aria-label="Breadcrumb" className="text-sm text-muted">
              <Link href="/learn" className="underline-offset-2 hover:text-brand-600 hover:underline">
                Courses
              </Link>{" "}
              / <span>{course.category}</span>
            </nav>
            <h1 className="mt-2.5 mb-1.5 font-display text-[clamp(30px,3.7vw,48px)] leading-[1.08] font-normal tracking-[-1.5px] text-ink">
              {titleHead} <span className="text-brand-600">{titleTail}</span>
            </h1>
            <p className="text-[15px] text-muted">
              {lessons.length} lessons · {course.hours} hrs · {course.level} · Video course, watch anytime
            </p>
          </div>

          {owned ? (
            <div className="w-full max-w-95 min-w-60 flex-[0_1_380px]">
              <div className="mb-2 flex justify-between text-sm font-bold text-ink">
                <span>Course progress</span>
                <span>
                  {done}/{lessons.length} lessons · {Math.round(pct * 100)}%
                </span>
              </div>
              <ProgressBar value={pct} tone="brand" aria-label="Course progress" />
            </div>
          ) : (
            <div className="hidden flex-wrap items-center justify-end gap-x-3.5 gap-y-2.5 md:flex">
              <span className="font-display text-[32px] leading-none font-medium tracking-[-0.5px] text-ink">
                {formatPrice(course.price)}
              </span>
              <span className="text-[15px] text-muted line-through">{formatPrice(course.listPrice)}</span>
              {buy}
            </div>
          )}
        </div>
      </section>

      <main
        className={cn("mx-auto max-w-295 px-4.5 pt-[clamp(20px,2.4vw,28px)] pb-16 sm:px-6", !owned && "pb-32 md:pb-16")}
      >
        <div className="grid items-start gap-[clamp(24px,2.4vw,32px)] lg:grid-cols-[minmax(0,2.1fr)_minmax(300px,1fr)]">
          <div className="flex min-w-0 flex-col gap-4.5">
            <RealPlayer
              key={lesson.id}
              lesson={lesson}
              label={`Lesson ${index + 1} of ${lessons.length}`}
              loggedIn={loggedIn}
              owned={owned}
              loginHref={loginHref}
              onCompleted={onCompleted}
              onNext={index < lessons.length - 1 ? () => setSelectedId(lessons[index + 1].id) : null}
              onWatchPreview={() => setSelectedId(firstPreview.id)}
            />

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex gap-3">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={index === 0}
                  onClick={() => setSelectedId(lessons[index - 1].id)}
                  className="shadow-soft sm:text-base"
                >
                  ← Previous
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={index === lessons.length - 1}
                  onClick={() => setSelectedId(lessons[index + 1].id)}
                  className="shadow-soft sm:text-base"
                >
                  Next →
                </Button>
              </div>
              {completed.has(lesson.id) && (
                <span className="inline-flex min-h-11 items-center gap-2 rounded-full bg-success-50 px-4 text-sm font-bold text-success sm:text-base">
                  <Check className="size-4" strokeWidth={3} aria-hidden /> Completed
                </span>
              )}
            </div>

            <div className="grid items-start gap-8 pt-3.5 md:grid-cols-[minmax(0,1.75fr)_minmax(240px,1fr)]">
              <div>
                <h2 className="text-2xl leading-tight font-bold tracking-[-0.02em] text-ink">About this course</h2>
                <p className="mt-3.5 text-[17px] leading-relaxed text-body">{course.description}</p>
                <h3 className="mt-8.5 text-lg font-bold tracking-[-0.01em] text-ink">What you&apos;ll learn</h3>
                <ul className="mt-3 flex flex-col gap-2.5">
                  {course.outcomes.map((o) => (
                    <li key={o} className="flex items-start gap-3 text-base leading-normal text-body sm:text-[17px]">
                      <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-brand-100 text-brand-700">
                        <Check className="size-3.5" strokeWidth={3} aria-hidden />
                      </span>
                      {o}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-3xl border border-line bg-white px-5 py-5.5">
                <p className="text-[13px] font-bold tracking-[1.2px] text-muted uppercase">Skills you&apos;ll build</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {course.skills.map((s) => (
                    <span
                      key={s}
                      className="rounded-full bg-brand-100 px-3.5 py-2 text-sm font-semibold text-brand-700"
                    >
                      {s}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>

          <aside aria-label="Course content" className="lg:sticky lg:top-24">
            <div className="overflow-hidden rounded-[28px] border border-line bg-white pb-2.5">
              <div className="flex items-baseline justify-between gap-2.5 px-6 pt-5 pb-2.5">
                <p className="font-display text-[22px] font-medium text-ink">Course content</p>
                <span className="text-sm font-bold text-muted">
                  {owned ? `${done}/${lessons.length} done` : `${lessons.length} lessons`}
                </span>
              </div>
              <ol
                className="scrollbar-thin px-2.5 lg:max-h-[calc(100vh-12rem)] lg:overflow-y-auto"
                data-testid="lesson-list"
              >
                {lessons.map((l, i) => {
                  const isCurrent = l.id === lesson.id;
                  const isDone = completed.has(l.id);
                  const isLocked = !owned && !l.isPreview;
                  return (
                    <li key={l.id}>
                      <button
                        type="button"
                        onClick={() => setSelectedId(l.id)}
                        aria-current={isCurrent ? "true" : undefined}
                        data-testid="lesson-row"
                        data-locked={isLocked}
                        className={cn(
                          "flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-2xl px-3.5 py-3 text-left transition-colors",
                          isCurrent ? "bg-brand-50" : "hover:bg-mist",
                        )}
                      >
                        <span
                          aria-hidden
                          className={cn(
                            "grid size-8 shrink-0 place-items-center rounded-full text-xs font-bold",
                            isDone
                              ? "bg-success-50 text-success"
                              : isCurrent
                                ? "bg-brand-600 text-white"
                                : "bg-mist text-muted",
                          )}
                        >
                          {isDone ? (
                            <Check className="size-4" strokeWidth={3} />
                          ) : isLocked ? (
                            <Lock className="size-3.5" />
                          ) : isCurrent ? (
                            <Play className="size-3.5 fill-current" />
                          ) : (
                            i + 1
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-[15px] leading-snug font-semibold text-ink">{l.title}</span>
                          <span className="block text-[13px] text-muted">
                            {isLocked
                              ? "Locked"
                              : l.isPreview && !owned
                                ? "Free preview"
                                : isDone
                                  ? "Completed"
                                  : "Video"}
                            {l.durationSec ? ` · ${formatClock(l.durationSec)}` : ""}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>
          </aside>
        </div>
      </main>

      {!owned && (
        <div className="fixed inset-x-0 bottom-0 z-30 flex items-center justify-between gap-3 border-t border-line bg-white px-4.5 py-3 md:hidden">
          <span className="flex flex-col leading-tight">
            <span className="text-[13px] text-muted line-through">{formatPrice(course.listPrice)}</span>
            <span className="font-display text-[22px] font-medium text-ink">{formatPrice(course.price)}</span>
          </span>
          {buy}
        </div>
      )}
    </div>
  );
}

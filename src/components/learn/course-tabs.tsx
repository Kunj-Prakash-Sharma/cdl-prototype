"use client";

import { useRef, useState } from "react";
import { Check, Lock } from "lucide-react";
import { cn } from "@/lib/format";
import type { CourseContentView, LessonView, ResourceView } from "@/modules/catalog/types";
import { ResourceRow } from "./lesson-details";

type Props = {
  content: CourseContentView;
  lessons: LessonView[];
  resources: ResourceView[];
  loggedIn: boolean;
  owned: boolean;
  loginHref: string;
};

const TABS = [
  { id: "overview", label: "Overview" },
  { id: "resources", label: "Resources" },
] as const;
type TabId = (typeof TABS)[number]["id"];

/**
 * Course-level tabs under the lesson text (docs/specs/course-content.md, section 7): Overview = the course text the admin
 * wrote ("About this course", "What you'll learn", computed "Skills you'll build"); Resources = every file of the
 * course, grouped by lesson. Standard tab pattern: arrow keys move between tabs, only the open panel is rendered.
 */
export function CourseTabs({ content, lessons, resources, loggedIn, owned, loginHref }: Props) {
  const [tab, setTab] = useState<TabId>("overview");
  const refs = useRef<Record<TabId, HTMLButtonElement | null>>({ overview: null, resources: null });

  function onKeyDown(e: React.KeyboardEvent) {
    const i = TABS.findIndex((t) => t.id === tab);
    let next = i;
    if (e.key === "ArrowRight") next = (i + 1) % TABS.length;
    else if (e.key === "ArrowLeft") next = (i - 1 + TABS.length) % TABS.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = TABS.length - 1;
    else return;
    e.preventDefault();
    const id = TABS[next]!.id;
    setTab(id);
    refs.current[id]?.focus();
  }

  const groups = lessons
    .map((lesson) => ({ lesson, files: resources.filter((r) => r.lessonId === lesson.id) }))
    .filter((g) => g.files.length > 0);

  return (
    <div className="pt-3.5" data-testid="course-tabs">
      <div role="tablist" aria-label="Course" onKeyDown={onKeyDown} className="flex gap-2 border-b border-line">
        {TABS.map((t) => {
          const selected = t.id === tab;
          return (
            <button
              key={t.id}
              ref={(el) => {
                refs.current[t.id] = el;
              }}
              type="button"
              role="tab"
              id={`tab-${t.id}`}
              aria-selected={selected}
              aria-controls={`panel-${t.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setTab(t.id)}
              className={cn(
                "-mb-px min-h-11 cursor-pointer border-b-[3px] px-4 text-base font-bold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-600",
                selected ? "border-brand-600 text-brand-700" : "border-transparent text-muted hover:text-ink",
              )}
            >
              {t.label}
              {t.id === "resources" && resources.length > 0 && (
                <span className="ml-2 rounded-full bg-mist px-2 py-0.5 text-xs text-muted">{resources.length}</span>
              )}
            </button>
          );
        })}
      </div>

      {tab === "overview" ? (
        <div
          role="tabpanel"
          id="panel-overview"
          aria-labelledby="tab-overview"
          className="grid items-start gap-8 pt-6 md:grid-cols-[minmax(0,1.75fr)_minmax(240px,1fr)]"
        >
          <div>
            <h2 className="text-2xl leading-tight font-bold tracking-[-0.02em] text-ink">About this course</h2>
            <p
              className="mt-3.5 text-[17px] leading-relaxed whitespace-pre-line text-body"
              data-testid="course-description"
            >
              {content.description}
            </p>
            {content.outcomes.length > 0 && (
              <>
                <h3 className="mt-8.5 text-lg font-bold tracking-[-0.01em] text-ink">What you&apos;ll learn</h3>
                <ul className="mt-3 flex flex-col gap-2.5" data-testid="course-outcomes">
                  {content.outcomes.map((o) => (
                    <li key={o} className="flex items-start gap-3 text-base leading-normal text-body sm:text-[17px]">
                      <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-brand-100 text-brand-700">
                        <Check className="size-3.5" strokeWidth={3} aria-hidden />
                      </span>
                      {o}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </div>
          {content.skills.length > 0 && (
            <div className="rounded-3xl border border-line bg-white px-5 py-5.5">
              <p className="text-[13px] font-bold tracking-[1.2px] text-muted uppercase">Skills you&apos;ll build</p>
              <ul className="mt-3 flex flex-wrap gap-2" data-testid="course-skills">
                {content.skills.map((s) => (
                  <li key={s} className="rounded-full bg-brand-100 px-3.5 py-2 text-sm font-semibold text-brand-700">
                    {s}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <div
          role="tabpanel"
          id="panel-resources"
          aria-labelledby="tab-resources"
          className="pt-6"
          data-testid="course-resources"
        >
          {groups.length === 0 ? (
            <p className="text-base text-muted">No files for this course yet.</p>
          ) : (
            <div className="flex flex-col gap-6">
              {groups.map(({ lesson, files }) => {
                const locked = !owned && !lesson.isPreview;
                return (
                  <section key={lesson.id} aria-label={lesson.title}>
                    <h3 className="flex items-center gap-2 text-lg font-bold tracking-[-0.01em] text-ink">
                      {locked && <Lock className="size-4 text-muted" aria-label="Locked" />}
                      {lesson.title}
                    </h3>
                    <ul className="mt-2.5 flex flex-col gap-2">
                      {files.map((r) => (
                        <ResourceRow
                          key={r.id}
                          resource={r}
                          locked={locked}
                          loggedIn={loggedIn}
                          loginHref={loginHref}
                        />
                      ))}
                    </ul>
                  </section>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

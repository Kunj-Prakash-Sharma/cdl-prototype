"use client";

import { useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { cn } from "@/lib/format";

export type AdminTab = {
  id: string;
  label: string;
  count?: number;
  /** Amber count badge (something needs attention). */ amber?: boolean;
  panel: ReactNode;
};

/**
 * Tabs for an admin page. Every panel stays mounted (hidden when not shown), so a half-typed form or an open list
 * survives switching. Arrow keys, Home and End move between tabs.
 */
export function AdminTabs({
  tabs,
  label,
  value,
  onValueChange,
}: {
  tabs: AdminTab[];
  label: string;
  /** Set both to control the open tab from outside (for example a link that jumps to Trash). */
  value?: string;
  onValueChange?: (id: string) => void;
}) {
  const uid = useId();
  const [inner, setInner] = useState(tabs[0]!.id);
  const active = value ?? inner;
  const setActive = (id: string) => {
    setInner(id);
    onValueChange?.(id);
  };
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  function onKeyDown(e: KeyboardEvent, index: number) {
    const last = tabs.length - 1;
    const next =
      e.key === "ArrowRight"
        ? index === last
          ? 0
          : index + 1
        : e.key === "ArrowLeft"
          ? index === 0
            ? last
            : index - 1
          : e.key === "Home"
            ? 0
            : e.key === "End"
              ? last
              : null;
    if (next === null) return;
    e.preventDefault();
    setActive(tabs[next]!.id);
    buttons.current[next]?.focus();
  }

  return (
    <div>
      <div role="tablist" aria-label={label} className="flex gap-1 border-b border-line">
        {tabs.map((tab, i) => {
          const selected = tab.id === active;
          return (
            <button
              key={tab.id}
              ref={(el) => {
                buttons.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`${uid}-tab-${tab.id}`}
              aria-selected={selected}
              aria-controls={`${uid}-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActive(tab.id)}
              onKeyDown={(e) => onKeyDown(e, i)}
              className={cn(
                "-mb-px inline-flex min-h-11 cursor-pointer items-center gap-2 border-b-2 px-4 text-base font-bold transition-colors",
                selected ? "border-brand-600 text-brand-700" : "border-transparent text-muted hover:text-ink",
              )}
            >
              {tab.label}
              {tab.count !== undefined && tab.count > 0 && (
                <span
                  className={cn(
                    "rounded-full px-2 py-0.5 text-xs font-bold",
                    tab.amber ? "bg-sun-100 text-sun-700" : "bg-mist text-body",
                  )}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {tabs.map((tab) => (
        <div
          key={tab.id}
          role="tabpanel"
          id={`${uid}-panel-${tab.id}`}
          aria-labelledby={`${uid}-tab-${tab.id}`}
          hidden={tab.id !== active}
          className="pt-6"
        >
          {tab.panel}
        </div>
      ))}
    </div>
  );
}

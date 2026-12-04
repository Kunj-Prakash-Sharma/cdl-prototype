"use client";

import { useId, useState } from "react";
import { Check, Plus, X } from "lucide-react";
import { cn } from "@/lib/format";
import { MAX_SKILLS } from "@/modules/catalog/content-rules";

/**
 * Skill picker for the lesson dialog: the chosen skills (each removable), a "Suggested skills" row of toggle chips,
 * and a box to add your own (Enter or comma; it autocompletes from the skills already used so wording stays the
 * same). The parent owns the state; this only shows it and reports clicks. Text typed and not yet added is added when
 * the box loses focus, so pressing Save never loses it.
 */
export function SkillChips({
  selected,
  suggested,
  vocabulary,
  onToggle,
  onAdd,
  inputId,
  error,
}: {
  selected: string[];
  suggested: string[];
  vocabulary: string[];
  onToggle: (label: string) => void;
  /** Returns an error message to show, or null when the text was added (or ignored as a duplicate). */
  onAdd: (raw: string) => string | null;
  inputId: string;
  error?: string;
}) {
  const listId = useId();
  const [text, setText] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const selectedKeys = new Set(selected.map((s) => s.toLowerCase()));
  const message = addError ?? error;

  function commit(raw: string) {
    if (raw.trim() === "") return;
    const failure = onAdd(raw);
    setAddError(failure);
    if (failure === null) setText("");
  }

  return (
    <div className="flex flex-col gap-3">
      <ul className="flex flex-wrap gap-2" aria-label="Chosen skills">
        {selected.map((skill) => (
          <li
            key={skill}
            className="inline-flex min-h-9 items-center gap-1 rounded-full bg-brand-50 py-1 pr-1 pl-3.5 text-sm font-semibold text-brand-700"
          >
            {skill}
            <button
              type="button"
              onClick={() => onToggle(skill)}
              aria-label={`Remove skill ${skill}`}
              className="grid size-7 cursor-pointer place-items-center rounded-full hover:bg-brand-100"
            >
              <X className="size-3.5" aria-hidden />
            </button>
          </li>
        ))}
        {selected.length === 0 && <li className="text-sm text-muted">No skills chosen yet.</li>}
      </ul>

      <div className="flex gap-2">
        <input
          id={inputId}
          value={text}
          list={listId}
          onChange={(e) => {
            const value = e.target.value;
            if (value.includes(",")) {
              // A comma ends a skill: add what came before it, keep what came after.
              const [head = "", ...rest] = value.split(",");
              commit(head);
              setText(rest.join(","));
            } else {
              setText(value);
              setAddError(null);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault(); // Enter adds a chip, it does not save the lesson
              commit(text);
            }
          }}
          onBlur={() => commit(text)}
          placeholder="Type a skill, press Enter"
          aria-label="Add a skill"
          aria-invalid={message ? true : undefined}
          aria-describedby={message ? `${inputId}-error` : undefined}
          autoComplete="off"
          maxLength={60}
          className="min-h-11 min-w-0 flex-1 rounded-full border-[1.5px] border-line-strong bg-white px-4 text-base text-ink outline-none focus:border-brand-600"
        />
        <button
          type="button"
          onClick={() => commit(text)}
          aria-label="Add skill"
          className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-full border-[1.5px] border-line-strong text-ink hover:border-brand-600"
        >
          <Plus className="size-4" aria-hidden />
        </button>
        <datalist id={listId}>
          {vocabulary.map((label) => (
            <option key={label} value={label} />
          ))}
        </datalist>
      </div>
      {message && (
        <p id={`${inputId}-error`} role="alert" className="text-sm font-medium text-danger">
          {message}
        </p>
      )}
      <p className="text-xs text-muted">
        {selected.length} of {MAX_SKILLS} skills. Separate with a comma or press Enter.
      </p>

      {suggested.length > 0 && (
        <div>
          <p className="mb-2 text-sm font-bold text-ink">Suggested skills</p>
          <ul className="flex flex-wrap gap-2">
            {suggested.map((skill) => {
              const on = selectedKeys.has(skill.toLowerCase());
              return (
                <li key={skill}>
                  <button
                    type="button"
                    aria-pressed={on}
                    onClick={() => onToggle(skill)}
                    className={cn(
                      "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border-[1.5px] px-4 text-sm font-semibold transition-colors",
                      on
                        ? "border-brand-600 bg-brand-600 text-white"
                        : "border-line-strong bg-white text-ink hover:border-brand-600",
                    )}
                  >
                    {on && <Check className="size-3.5" aria-hidden />}
                    {skill}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}

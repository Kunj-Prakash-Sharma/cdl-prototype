"use client";

import { useMemo, useState } from "react";
import {
  DESCRIPTION_MAX,
  DESCRIPTION_MIN,
  MAX_SKILLS,
  SKILL_MAX_LENGTH,
  SKILL_MIN_LENGTH,
} from "@/modules/catalog/content-rules";
import { MAX_TITLE_LENGTH } from "@/modules/catalog/limits";
import {
  cleanSkill,
  effectiveSkills,
  normalizeSkills,
  skillKey,
  suggestSkills,
  type VocabularyEntry,
} from "@/modules/catalog/skills";
import type { LessonView } from "@/modules/catalog/types";

// The form state of one lesson's title, description, skills and free-preview switch, shared by the Add/Edit dialog and
// the inline Details form on the course page (docs/specs/admin-redesign.md). Limits come from the same constants the
// server checks. `dirty` says whether the form differs from the saved lesson (used for "Discard changes?").

export type LessonErrors = { title?: string; description?: string; skills?: string };

const sameSkills = (a: readonly string[], b: readonly string[]) => {
  const left = a.map(skillKey).sort();
  const right = b.map(skillKey).sort();
  return left.length === right.length && left.every((key, i) => key === right[i]);
};

export function useLessonDraft({ lesson, vocabulary }: { lesson?: LessonView; vocabulary: VocabularyEntry[] }) {
  const editing = lesson !== undefined;
  const [title, setTitle] = useState(lesson?.title ?? "");
  const [description, setDescription] = useState(lesson?.description ?? "");
  const [preview, setPreview] = useState(lesson?.isPreview ?? false);
  // `manual` = skills the admin ticked or typed. `dismissed` = suggestions the admin unticked (they never come back).
  const [manual, setManual] = useState<string[]>(lesson?.skills ?? []);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const [skillsNote, setSkillsNote] = useState<string | null>(null); // "at most 8" notice from a click

  const suggested = useMemo(() => suggestSkills({ title, description, vocabulary }), [title, description, vocabulary]);
  const selected = effectiveSkills({ manual, suggested, dismissed, autoSelect: !editing });
  const vocabularyLabels = useMemo(() => vocabulary.map((v) => v.label), [vocabulary]);

  function validate(next = { title, description, selected }): LessonErrors {
    const found: LessonErrors = {};
    const t = next.title.trim();
    if (t.length === 0) found.title = "Enter a title.";
    else if (t.length > MAX_TITLE_LENGTH) found.title = `Keep the title to ${MAX_TITLE_LENGTH} characters or fewer.`;
    const d = next.description.trim();
    if (d.length < DESCRIPTION_MIN)
      found.description = `Write at least ${DESCRIPTION_MIN} characters so learners know what the lesson covers (now ${d.length}).`;
    else if (d.length > DESCRIPTION_MAX)
      found.description = `Keep the description to ${DESCRIPTION_MAX} characters or fewer (now ${d.length}).`;
    if (!normalizeSkills(next.selected).ok) found.skills = "Add at least one skill.";
    return found;
  }

  function toggle(label: string) {
    const key = skillKey(label);
    setSkillsNote(null);
    if (selected.some((s) => skillKey(s) === key)) {
      setManual((m) => m.filter((s) => skillKey(s) !== key));
      setDismissed((d) => new Set(d).add(key));
    } else if (selected.length >= MAX_SKILLS) {
      setSkillsNote(`A lesson can have at most ${MAX_SKILLS} skills. Remove one first.`);
    } else {
      setManual((m) => [...m, cleanSkill(label)]);
      setDismissed((d) => {
        const next = new Set(d);
        next.delete(key);
        return next;
      });
    }
  }

  function addCustom(raw: string): string | null {
    const typed = cleanSkill(raw);
    if (typed.length < SKILL_MIN_LENGTH) return `A skill needs at least ${SKILL_MIN_LENGTH} characters.`;
    if (typed.length > SKILL_MAX_LENGTH) return `Keep a skill to ${SKILL_MAX_LENGTH} characters or fewer.`;
    const key = skillKey(typed);
    if (selected.some((s) => skillKey(s) === key)) return null; // already chosen
    if (selected.length >= MAX_SKILLS) return `A lesson can have at most ${MAX_SKILLS} skills. Remove one first.`;
    // Reuse the spelling already in use ("Interview skills", not "interview skill"), so the same skill is never created twice.
    const known = vocabulary.find((v) => skillKey(v.label) === key)?.label ?? typed;
    setManual((m) => [...m, known]);
    setDismissed((d) => {
      const next = new Set(d);
      next.delete(key);
      return next;
    });
    setSkillsNote(null);
    return null;
  }

  /** True when the form differs from the saved lesson (an Add form is dirty as soon as anything is typed). */
  const dirty = lesson
    ? title.trim() !== lesson.title ||
      description.trim() !== lesson.description ||
      preview !== lesson.isPreview ||
      !sameSkills(selected, lesson.skills)
    : title.trim() !== "" || description.trim() !== "" || selected.length > 0 || preview;

  return {
    editing,
    title,
    setTitle,
    description,
    setDescription,
    preview,
    setPreview,
    suggested,
    selected,
    vocabularyLabels,
    skillsNote,
    validate,
    toggle,
    addCustom,
    dirty,
  };
}

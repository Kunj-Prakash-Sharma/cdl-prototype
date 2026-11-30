"use client";

import { useRouter } from "next/navigation";
import { useId, useMemo, useRef, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { createLessonAction, updateLessonAction } from "@/modules/catalog/actions";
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
import type { CatalogErrorCode, LessonView } from "@/modules/catalog/types";
import { ERROR_TEXT } from "./lesson-errors";
import { ResourcePicker } from "./resource-picker";
import { ResourceUploadProgress } from "./resource-upload-progress";
import { SkillChips } from "./skill-chips";

// Add / Edit lesson dialog (docs/specs/course-content.md, sections 2 and 3). The same form does both. Limits come from the
// same constants the server checks. Save stays enabled so the errors are discoverable; focus moves to the first error.

type Errors = { title?: string; description?: string; skills?: string };

const field =
  "min-h-11 w-full min-w-0 rounded-2xl border-[1.5px] border-line-strong bg-white px-4 py-2.5 text-base text-ink outline-none focus:border-brand-600 aria-[invalid=true]:border-danger";

export function LessonDialog({
  open,
  onClose,
  courseSlug,
  lesson,
  vocabulary,
  existingResourceCount = 0,
}: {
  open: boolean;
  onClose: () => void;
  courseSlug: string;
  /** Set to edit this lesson; leave out to add a new one. */
  lesson?: LessonView;
  vocabulary: VocabularyEntry[];
  /** Files the lesson already has (counted against the limit of 10). */
  existingResourceCount?: number;
}) {
  // While files are uploading the dialog cannot be closed (Escape, backdrop, X): that would orphan the uploads.
  const busy = useRef(false);
  const close = () => {
    if (!busy.current) onClose();
  };
  return (
    <Modal open={open} onClose={close} label={lesson ? "Edit lesson" : "Add lesson"} size="md">
      {/* Mounted per open, so every open starts from the saved lesson (or empty). */}
      {open && (
        <LessonForm
          courseSlug={courseSlug}
          lesson={lesson}
          vocabulary={vocabulary}
          existingResourceCount={existingResourceCount}
          onBusyChange={(value) => (busy.current = value)}
          onClose={onClose}
        />
      )}
    </Modal>
  );
}

function LessonForm({
  courseSlug,
  lesson,
  vocabulary,
  existingResourceCount,
  onBusyChange,
  onClose,
}: {
  courseSlug: string;
  lesson?: LessonView;
  vocabulary: VocabularyEntry[];
  existingResourceCount: number;
  onBusyChange: (busy: boolean) => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const uid = useId();
  const ids = { title: `${uid}-title`, description: `${uid}-description`, skills: `${uid}-skills` };
  const editing = lesson !== undefined;

  const [title, setTitle] = useState(lesson?.title ?? "");
  const [description, setDescription] = useState(lesson?.description ?? "");
  const [preview, setPreview] = useState(lesson?.isPreview ?? false);
  // `manual` = skills the admin ticked or typed. `dismissed` = suggestions the admin unticked (they never come back).
  const [manual, setManual] = useState<string[]>(lesson?.skills ?? []);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const [skillsNote, setSkillsNote] = useState<string | null>(null); // "at most 8" notice from a click
  const [submitted, setSubmitted] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  // Set once the lesson is saved and there are files to send: the form gives way to the upload progress.
  const [uploading, setUploading] = useState<{ lessonId: string } | null>(null);
  const [pending, setPending] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const suggested = useMemo(() => suggestSkills({ title, description, vocabulary }), [title, description, vocabulary]);
  const selected = effectiveSkills({ manual, suggested, dismissed, autoSelect: !editing });
  const vocabularyLabels = useMemo(() => vocabulary.map((v) => v.label), [vocabulary]);

  function validate(next = { title, description, selected }): Errors {
    const found: Errors = {};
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

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    setServerError(null);
    const found = validate();
    const first = (["title", "description", "skills"] as const).find((k) => found[k]);
    if (first) return document.getElementById(ids[first])?.focus();

    setPending(true);
    try {
      const body = { title: title.trim(), description: description.trim(), skills: selected, isPreview: preview };
      let savedId: string | null = null;
      let failureCode: CatalogErrorCode | null = null;
      if (lesson) {
        const result = await updateLessonAction({ lessonId: lesson.id, ...body });
        if (result.ok) savedId = lesson.id;
        else failureCode = result.code;
      } else {
        const result = await createLessonAction({ courseSlug, ...body });
        if (result.ok) savedId = result.lessonId;
        else failureCode = result.code;
      }
      if (savedId) {
        router.refresh();
        if (files.length === 0) return onClose();
        return setUploading({ lessonId: savedId });
      }
      setServerError(ERROR_TEXT[failureCode!] ?? ERROR_TEXT.unavailable!);
    } catch {
      setServerError(ERROR_TEXT.unavailable!);
    } finally {
      setPending(false);
    }
  }

  // After the first Save attempt the errors follow what is typed, so they clear as soon as they are fixed.
  const shown: Errors = submitted ? validate() : {};

  if (uploading) {
    return (
      <ResourceUploadProgress
        lessonId={uploading.lessonId}
        files={files}
        onBusyChange={onBusyChange}
        onDone={onClose}
      />
    );
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-5 p-6 pr-14 sm:p-7 sm:pr-16">
      <h2 className="text-xl font-extrabold text-ink">{editing ? "Edit lesson" : "Add lesson"}</h2>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.title} className="text-sm font-bold text-ink">
          Title
        </label>
        <input
          id={ids.title}
          data-autofocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={MAX_TITLE_LENGTH + 40}
          aria-invalid={shown.title ? true : undefined}
          aria-describedby={shown.title ? `${ids.title}-error` : undefined}
          className={field}
        />
        {shown.title && <FieldError id={`${ids.title}-error`}>{shown.title}</FieldError>}
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.description} className="text-sm font-bold text-ink">
          Description
        </label>
        <textarea
          id={ids.description}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={4}
          aria-invalid={shown.description ? true : undefined}
          aria-describedby={`${ids.description}-hint${shown.description ? ` ${ids.description}-error` : ""}`}
          className={field}
        />
        <p id={`${ids.description}-hint`} className="text-xs text-muted">
          {description.trim().length} of {DESCRIPTION_MAX} characters. Shown to learners as plain text.
        </p>
        {shown.description && <FieldError id={`${ids.description}-error`}>{shown.description}</FieldError>}
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.skills} className="text-sm font-bold text-ink">
          Skills
        </label>
        <SkillChips
          selected={selected}
          suggested={suggested}
          vocabulary={vocabularyLabels}
          onToggle={toggle}
          onAdd={addCustom}
          inputId={ids.skills}
          error={shown.skills ?? skillsNote ?? undefined}
        />
      </div>

      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-bold text-ink">Files for learners (optional)</span>
        <ResourcePicker files={files} onChange={setFiles} existingCount={existingResourceCount} />
      </div>

      <label className="flex min-h-11 cursor-pointer items-start gap-3 text-sm text-body">
        <input
          type="checkbox"
          role="switch"
          checked={preview}
          onChange={(e) => setPreview(e.target.checked)}
          className="mt-0.5 size-5 shrink-0 accent-brand-600"
        />
        <span>
          <span className="font-bold text-ink">Free preview</span>
          <br />
          Anyone can watch this lesson without buying the course.
        </span>
      </label>

      {serverError && (
        <p role="alert" className="text-sm font-medium text-danger">
          {serverError}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={onClose} disabled={pending}>
          Cancel
        </Button>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : editing ? "Save changes" : "Add lesson"}
        </Button>
      </div>
      {!editing && (
        <p className="-mt-2 text-xs text-muted">
          It is added at the end as a draft. Upload its video from the lesson card, then publish.
        </p>
      )}
    </form>
  );
}

function FieldError({ id, children }: { id: string; children: string }) {
  return (
    <p id={id} role="alert" className="text-sm font-medium text-danger">
      {children}
    </p>
  );
}

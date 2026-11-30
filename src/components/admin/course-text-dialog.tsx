"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { setCourseContentAction } from "@/modules/catalog/actions";
import {
  COURSE_DESCRIPTION_MAX,
  COURSE_DESCRIPTION_MIN,
  MAX_OUTCOMES,
  OUTCOME_MAX_LENGTH,
  OUTCOME_MIN_LENGTH,
} from "@/modules/catalog/content-rules";
import { normalizeOutcomes } from "@/modules/catalog/skills";
import type { CourseContentView } from "@/modules/catalog/types";
import { ERROR_TEXT } from "./lesson-errors";

// "Course page" dialog (docs/specs/course-content.md, section 6): the description and the "What you'll learn" lines.
// It opens with the text learners see right now (the courses.ts placeholder until a first save), so the admin edits what is live.

type Errors = { description?: string; outcomes?: string };

const OUTCOME_ERROR = {
  empty: "Add at least one line.",
  too_many: `Use at most ${MAX_OUTCOMES} lines.`,
  too_short: `Each line needs at least ${OUTCOME_MIN_LENGTH} characters.`,
  too_long: `Keep each line to ${OUTCOME_MAX_LENGTH} characters or fewer.`,
} as const;

const field =
  "min-h-11 w-full min-w-0 rounded-2xl border-[1.5px] border-line-strong bg-white px-4 py-2.5 text-base text-ink outline-none focus:border-brand-600 aria-[invalid=true]:border-danger";

export function CourseTextDialog({
  open,
  onClose,
  courseSlug,
  content,
}: {
  open: boolean;
  onClose: () => void;
  courseSlug: string;
  content: CourseContentView;
}) {
  return (
    <Modal open={open} onClose={onClose} label="Course page" size="md">
      {/* Mounted per open, so every open starts from the saved text. */}
      {open && <CourseTextForm courseSlug={courseSlug} content={content} onClose={onClose} />}
    </Modal>
  );
}

function CourseTextForm({
  courseSlug,
  content,
  onClose,
}: {
  courseSlug: string;
  content: CourseContentView;
  onClose: () => void;
}) {
  const router = useRouter();
  const uid = useId();
  const ids = { description: `${uid}-description`, outcomes: `${uid}-outcomes` };
  const [description, setDescription] = useState(content.description);
  const [outcomes, setOutcomes] = useState(content.outcomes.join("\n"));
  const [submitted, setSubmitted] = useState(false);
  const [pending, setPending] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const lines = outcomes.split("\n");

  function validate(): Errors {
    const found: Errors = {};
    const d = description.trim().length;
    if (d < COURSE_DESCRIPTION_MIN)
      found.description = `Write at least ${COURSE_DESCRIPTION_MIN} characters (now ${d}).`;
    else if (d > COURSE_DESCRIPTION_MAX)
      found.description = `Keep it to ${COURSE_DESCRIPTION_MAX} characters or fewer (now ${d}).`;
    const checked = normalizeOutcomes(lines);
    if (!checked.ok) found.outcomes = OUTCOME_ERROR[checked.reason];
    return found;
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    setServerError(null);
    const found = validate();
    const first = (["description", "outcomes"] as const).find((k) => found[k]);
    if (first) return document.getElementById(ids[first])?.focus();

    setPending(true);
    try {
      const result = await setCourseContentAction({ courseSlug, description: description.trim(), outcomes: lines });
      if (result.ok) {
        router.refresh();
        return onClose();
      }
      setServerError(ERROR_TEXT[result.code] ?? ERROR_TEXT.unavailable!);
    } catch {
      setServerError(ERROR_TEXT.unavailable!);
    } finally {
      setPending(false);
    }
  }

  const shown: Errors = submitted ? validate() : {};
  const filled = lines.filter((l) => l.trim() !== "").length;

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-5 p-6 pr-14 sm:p-7 sm:pr-16">
      <h2 className="text-xl font-extrabold text-ink">Course page</h2>
      {!content.customised && (
        <p className="rounded-2xl bg-sun-100 px-4 py-3 text-sm text-sun-700">
          Learners currently see the placeholder text below. Saving replaces it.
        </p>
      )}

      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.description} className="text-sm font-bold text-ink">
          Course description
        </label>
        <textarea
          id={ids.description}
          data-autofocus
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={6}
          aria-invalid={shown.description ? true : undefined}
          aria-describedby={`${ids.description}-hint${shown.description ? ` ${ids.description}-error` : ""}`}
          className={field}
        />
        <p id={`${ids.description}-hint`} className="text-xs text-muted">
          {description.trim().length} of {COURSE_DESCRIPTION_MAX} characters. Shown as plain text; line breaks are kept.
        </p>
        {shown.description && (
          <p id={`${ids.description}-error`} role="alert" className="text-sm font-medium text-danger">
            {shown.description}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor={ids.outcomes} className="text-sm font-bold text-ink">
          What you&apos;ll learn
        </label>
        <textarea
          id={ids.outcomes}
          value={outcomes}
          onChange={(e) => setOutcomes(e.target.value)}
          rows={6}
          aria-invalid={shown.outcomes ? true : undefined}
          aria-describedby={`${ids.outcomes}-hint${shown.outcomes ? ` ${ids.outcomes}-error` : ""}`}
          className={field}
        />
        <p id={`${ids.outcomes}-hint`} className="text-xs text-muted">
          One point per line: {filled} of {MAX_OUTCOMES} lines, each {OUTCOME_MIN_LENGTH} to {OUTCOME_MAX_LENGTH}{" "}
          characters.
        </p>
        {shown.outcomes && (
          <p id={`${ids.outcomes}-error`} role="alert" className="text-sm font-medium text-danger">
            {shown.outcomes}
          </p>
        )}
      </div>

      <div>
        <p className="text-sm font-bold text-ink">Skills you&apos;ll build</p>
        {content.skills.length > 0 ? (
          <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Skills you'll build">
            {content.skills.map((skill) => (
              <li key={skill} className="rounded-full bg-mist px-2.5 py-0.5 text-xs font-semibold text-body">
                {skill}
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-1 text-sm text-muted">None yet: publish a lesson that has skills.</p>
        )}
        <p className="mt-2 text-xs text-muted">
          Not typed here: it is worked out from the skills of your published lessons (up to 12).
        </p>
      </div>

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
          {pending ? "Saving…" : "Save"}
        </Button>
      </div>
    </form>
  );
}

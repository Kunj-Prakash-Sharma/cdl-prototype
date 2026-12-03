"use client";

import { useState } from "react";
import Link from "next/link";
import { Download, FileText, Lock } from "lucide-react";
import { getResourceDownloadAction } from "@/modules/catalog/actions";
import type { LessonView, ResourceView } from "@/modules/catalog/types";
import { formatBytes } from "@/lib/format";

type Props = {
  lesson: LessonView;
  resources: ResourceView[]; // this lesson's ready files (names only; the link comes from the server on click)
  loggedIn: boolean;
  owned: boolean;
  loginHref: string;
};

/** What the learner may see in words. The server decides again on every click; this only mirrors it. */
const DOWNLOAD_ERROR: Record<string, string> = {
  login_required: "Log in to download this file.",
  not_entitled: "This file unlocks with the full course.",
  not_found: "This file is no longer available.",
  rate_limited: "Too many downloads. Try again in a little while.",
  unavailable: "Could not start the download. Try again.",
};

/**
 * Under the player (docs/specs/course-content.md, section 7): the lesson description, its skills and its files.
 * A lesson without a description or skills shows no empty box. Files are locked without access.
 */
export function LessonDetails({ lesson, resources, loggedIn, owned, loginHref }: Props) {
  const hasText = lesson.description.trim().length > 0;
  const hasSkills = lesson.skills.length > 0;
  if (!hasText && !hasSkills && resources.length === 0) return null;
  const locked = !owned && !lesson.isPreview;

  return (
    <section aria-label="About this lesson" className="flex flex-col gap-5" data-testid="lesson-details">
      {hasText && (
        <div>
          <h2 className="text-xl leading-tight font-bold tracking-[-0.02em] text-ink">About this lesson</h2>
          {/* Plain text only (never HTML); line breaks are kept. */}
          <p
            className="mt-2.5 text-base leading-relaxed whitespace-pre-line text-body"
            data-testid="lesson-description"
          >
            {lesson.description}
          </p>
        </div>
      )}

      {hasSkills && (
        <div>
          <p className="text-[13px] font-bold tracking-[1.2px] text-muted uppercase">Skills in this lesson</p>
          <ul className="mt-2.5 flex flex-wrap gap-2" data-testid="lesson-skills">
            {lesson.skills.map((s) => (
              <li key={s} className="rounded-full bg-brand-100 px-3.5 py-2 text-sm font-semibold text-brand-700">
                {s}
              </li>
            ))}
          </ul>
        </div>
      )}

      {resources.length > 0 && (
        <div>
          <p className="text-[13px] font-bold tracking-[1.2px] text-muted uppercase">Files</p>
          {locked && (
            <p
              className="mt-2 inline-flex items-center gap-2 text-sm font-semibold text-muted"
              data-testid="files-locked"
            >
              <Lock className="size-4" aria-hidden /> Unlocks with the full course
            </p>
          )}
          <ul className="mt-2.5 flex flex-col gap-2" data-testid="lesson-resources">
            {resources.map((r) => (
              <ResourceRow key={r.id} resource={r} locked={locked} loggedIn={loggedIn} loginHref={loginHref} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

export function ResourceRow({
  resource,
  locked,
  loggedIn,
  loginHref,
}: {
  resource: ResourceView;
  locked: boolean;
  loggedIn: boolean;
  loginHref: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function download() {
    setBusy(true);
    setError(null);
    try {
      const res = await getResourceDownloadAction({ resourceId: resource.id });
      if (res.ok) {
        // The link answers with "attachment", so the browser saves the file and this page stays open.
        window.location.assign(res.url);
      } else {
        setError(DOWNLOAD_ERROR[res.code] ?? DOWNLOAD_ERROR.unavailable);
      }
    } catch {
      setError(DOWNLOAD_ERROR.unavailable);
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="rounded-2xl border border-line bg-white px-4 py-2.5" data-testid="lesson-resource">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <span className="flex min-w-0 flex-[1_1_12rem] items-center gap-3">
          <FileText className="size-5 shrink-0 text-muted" aria-hidden />
          <span className="min-w-0">
            <span className="block truncate text-[15px] font-semibold text-ink">{resource.title}</span>
            <span className="block truncate text-[13px] text-muted">
              {resource.fileName}
              {resource.sizeBytes ? ` · ${formatBytes(resource.sizeBytes)}` : ""}
            </span>
          </span>
        </span>
        {locked ? (
          <span className="inline-flex min-h-11 items-center gap-2 px-2 text-sm font-semibold text-muted">
            <Lock className="size-4" aria-hidden /> Locked
          </span>
        ) : !loggedIn ? (
          <Link
            href={loginHref}
            className="inline-flex min-h-11 items-center rounded-full border-[1.5px] border-line-strong px-4 text-sm font-bold text-ink hover:border-brand-600"
          >
            Log in to download
          </Link>
        ) : (
          <button
            type="button"
            onClick={download}
            disabled={busy}
            aria-label={`Download ${resource.title}`}
            className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-full border-[1.5px] border-line-strong px-4 text-sm font-bold text-ink hover:border-brand-600 disabled:opacity-45"
          >
            <Download className="size-4" aria-hidden /> {busy ? "Preparing…" : "Download"}
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-1.5 text-sm text-danger">
          {error}
        </p>
      )}
    </li>
  );
}

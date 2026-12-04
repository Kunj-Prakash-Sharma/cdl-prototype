"use client";

import { useRef, useState } from "react";
import { Paperclip, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatBytes } from "@/lib/format";
import { MAX_RESOURCES_PER_LESSON, RESOURCE_MAX_BYTES } from "@/modules/catalog/content-rules";
import { ALLOWED_RESOURCE_EXTENSIONS, validateResourceFile } from "@/modules/catalog/resources";

/**
 * Chooses the extra files (PDF, Word, Excel, PowerPoint, ZIP, images, text) for a lesson. A file that breaks a rule is
 * refused here with the reason, so only usable files reach the upload. The server checks everything again.
 */
export function ResourcePicker({
  files,
  onChange,
  existingCount,
}: {
  files: File[];
  onChange: (files: File[]) => void;
  /** Files the lesson already has, counted against the limit of 10. */
  existingCount: number;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [refused, setRefused] = useState<string[]>([]);

  function add(picked: File[]) {
    const next = [...files];
    const notes: string[] = [];
    for (const file of picked) {
      const checked = validateResourceFile({ fileName: file.name, contentType: file.type, sizeBytes: file.size });
      if (!checked.ok) {
        notes.push(
          `${file.name}: ${
            checked.code === "file_too_large"
              ? `over ${formatBytes(RESOURCE_MAX_BYTES)}`
              : checked.code === "file_type_not_allowed"
                ? "this type is not allowed"
                : "the file is empty"
          }.`,
        );
      } else if (existingCount + next.length >= MAX_RESOURCES_PER_LESSON) {
        notes.push(`${file.name}: a lesson can have at most ${MAX_RESOURCES_PER_LESSON} files.`);
      } else if (!next.some((f) => f.name === file.name && f.size === file.size)) {
        next.push(file);
      }
    }
    setRefused(notes);
    onChange(next);
  }

  return (
    <div className="flex flex-col gap-2">
      <input
        ref={input}
        type="file"
        multiple
        accept={ALLOWED_RESOURCE_EXTENSIONS.map((e) => `.${e}`).join(",")}
        className="sr-only"
        aria-label="Attach files"
        tabIndex={-1}
        onChange={(e) => {
          const picked = [...(e.target.files ?? [])];
          e.target.value = ""; // choosing the same file again must still fire
          add(picked);
        }}
      />
      <div>
        <Button size="sm" variant="secondary" onClick={() => input.current?.click()}>
          <Paperclip className="size-4" aria-hidden /> Attach files
        </Button>
      </div>
      <p className="text-xs text-muted">
        PDF, Word, Excel, PowerPoint, ZIP, PNG, JPG or text. Up to {formatBytes(RESOURCE_MAX_BYTES)} each,{" "}
        {MAX_RESOURCES_PER_LESSON} per lesson.
      </p>
      {files.length > 0 && (
        <ul className="flex flex-col gap-1.5" aria-label="Files to upload">
          {files.map((file) => (
            <li
              key={`${file.name}-${file.size}`}
              className="flex items-center justify-between gap-2 rounded-2xl bg-mist py-1 pr-1 pl-4 text-sm"
            >
              <span className="min-w-0 truncate">
                {file.name} <span className="text-muted">· {formatBytes(file.size)}</span>
              </span>
              <button
                type="button"
                onClick={() => onChange(files.filter((f) => f !== file))}
                aria-label={`Remove file ${file.name}`}
                className="grid size-9 shrink-0 cursor-pointer place-items-center rounded-full hover:bg-line"
              >
                <X className="size-4" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      {refused.length > 0 && (
        <ul role="alert" className="text-sm font-medium text-danger">
          {refused.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

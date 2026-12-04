"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type FormEvent } from "react";
import { FileText, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { cn, formatBytes } from "@/lib/format";
import { deleteResourceAction, renameResourceAction } from "@/modules/catalog/actions";
import { RESOURCE_TITLE_MAX } from "@/modules/catalog/content-rules";
import type { ResourceView } from "@/modules/catalog/types";
import { ConfirmDialog } from "./confirm-dialog";
import { ERROR_TEXT } from "./lesson-errors";

const STATE: Record<ResourceView["state"], { label: string; tone: string }> = {
  ready: { label: "Ready", tone: "bg-success-50 text-success" },
  uploading: { label: "Not finished", tone: "bg-sun-100 text-sun-700" },
  failed: { label: "Upload failed", tone: "bg-red-50 text-danger" },
};

/** The files attached to one lesson, each with Rename and Remove. A file that never finished uploading can be removed here. */
export function ResourceList({ resources }: { resources: ResourceView[] }) {
  if (resources.length === 0) return null;
  return (
    <ul className="mt-3 flex flex-col gap-1.5" aria-label="Files" data-testid="admin-resources">
      {resources.map((resource) => (
        <ResourceRow key={resource.id} resource={resource} />
      ))}
    </ul>
  );
}

function ResourceRow({ resource }: { resource: ResourceView }) {
  const router = useRouter();
  const [renaming, setRenaming] = useState(false);
  const [removing, setRemoving] = useState(false);
  const state = STATE[resource.state];

  return (
    <li
      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-mist py-1 pr-1 pl-3 text-sm"
      data-testid="admin-resource"
    >
      <span className="flex min-w-0 flex-[1_1_12rem] items-center gap-2">
        <FileText className="size-4 shrink-0 text-muted" aria-hidden />
        <span className="min-w-0 truncate">
          <span className="font-semibold text-ink" data-testid="admin-resource-title">
            {resource.title}
          </span>{" "}
          <span className="text-muted">
            {resource.fileName}
            {resource.sizeBytes ? ` · ${formatBytes(resource.sizeBytes)}` : ""}
          </span>
        </span>
        <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-xs font-bold", state.tone)}>{state.label}</span>
      </span>
      <span className="flex shrink-0 gap-1">
        <button
          type="button"
          onClick={() => setRenaming(true)}
          aria-label={`Rename file ${resource.title}`}
          className="grid size-11 cursor-pointer place-items-center rounded-full hover:bg-line"
        >
          <Pencil className="size-4" aria-hidden />
        </button>
        <button
          type="button"
          onClick={() => setRemoving(true)}
          aria-label={`Remove file ${resource.title}`}
          className="grid size-11 cursor-pointer place-items-center rounded-full hover:bg-line"
        >
          <Trash2 className="size-4" aria-hidden />
        </button>
      </span>
      <RenameDialog open={renaming} onClose={() => setRenaming(false)} resource={resource} />
      <ConfirmDialog
        open={removing}
        onClose={() => setRemoving(false)}
        title="Remove this file?"
        confirmLabel="Remove file"
        danger
        onConfirm={async () => {
          const result = await deleteResourceAction({ resourceId: resource.id });
          if (!result.ok) return ERROR_TEXT[result.code] ?? ERROR_TEXT.unavailable!;
          router.refresh();
          return null;
        }}
      >
        <p>
          <strong>{resource.title}</strong> disappears for learners right away. The stored file is erased after 7 days.
        </p>
      </ConfirmDialog>
    </li>
  );
}

function RenameDialog({ open, onClose, resource }: { open: boolean; onClose: () => void; resource: ResourceView }) {
  return (
    <Modal open={open} onClose={onClose} label="Rename file" size="sm">
      {open && <RenameForm resource={resource} onClose={onClose} />}
    </Modal>
  );
}

function RenameForm({ resource, onClose }: { resource: ResourceView; onClose: () => void }) {
  const router = useRouter();
  const id = useId();
  const [title, setTitle] = useState(resource.title);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const next = title.trim();
    if (next.length === 0 || next.length > RESOURCE_TITLE_MAX) {
      return setError(`Enter a name of 1 to ${RESOURCE_TITLE_MAX} characters.`);
    }
    if (next === resource.title) return onClose();
    setPending(true);
    setError(null);
    try {
      const result = await renameResourceAction({ resourceId: resource.id, title: next });
      if (result.ok) {
        router.refresh();
        return onClose();
      }
      setError(ERROR_TEXT[result.code] ?? ERROR_TEXT.unavailable!);
    } catch {
      setError(ERROR_TEXT.unavailable!);
    } finally {
      setPending(false);
    }
  }

  return (
    <form noValidate onSubmit={submit} className="flex flex-col gap-4 p-6 pr-14 sm:p-7 sm:pr-16">
      <h2 className="text-xl font-extrabold text-ink">Rename file</h2>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={id} className="text-sm font-bold text-ink">
          Name shown to learners
        </label>
        <input
          id={id}
          data-autofocus
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          aria-invalid={error ? true : undefined}
          className="min-h-11 rounded-2xl border-[1.5px] border-line-strong bg-white px-4 text-base text-ink outline-none focus:border-brand-600 aria-[invalid=true]:border-danger"
        />
        {error && (
          <p role="alert" className="text-sm font-medium text-danger">
            {error}
          </p>
        )}
      </div>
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

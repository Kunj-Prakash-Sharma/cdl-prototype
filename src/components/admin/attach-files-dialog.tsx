"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { ResourcePicker } from "./resource-picker";
import { ResourceUploadProgress } from "./resource-upload-progress";

/**
 * "Attach files" on a lesson that already exists (docs/specs/admin-redesign.md, section 3.1). Same picker and the same
 * upload progress as the Add lesson dialog; the lesson is already saved, so a failed file loses nothing and has a Retry.
 * While files are uploading the dialog cannot be closed (that would orphan the uploads).
 */
export function AttachFilesDialog({
  open,
  onClose,
  lessonId,
  lessonTitle,
  existingCount,
}: {
  open: boolean;
  onClose: () => void;
  lessonId: string;
  lessonTitle: string;
  existingCount: number;
}) {
  const busy = useRef(false);
  const close = () => {
    if (!busy.current) onClose();
  };
  return (
    <Modal open={open} onClose={close} label="Attach files" size="md">
      {open && (
        <AttachBody
          lessonId={lessonId}
          lessonTitle={lessonTitle}
          existingCount={existingCount}
          onBusyChange={(value) => (busy.current = value)}
          onClose={onClose}
        />
      )}
    </Modal>
  );
}

function AttachBody({
  lessonId,
  lessonTitle,
  existingCount,
  onBusyChange,
  onClose,
}: {
  lessonId: string;
  lessonTitle: string;
  existingCount: number;
  onBusyChange: (busy: boolean) => void;
  onClose: () => void;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [uploading, setUploading] = useState(false);

  if (uploading) {
    return <ResourceUploadProgress lessonId={lessonId} files={files} onBusyChange={onBusyChange} onDone={onClose} />;
  }
  return (
    <div className="flex flex-col gap-5 p-6 pr-14 sm:p-7 sm:pr-16">
      <div>
        <h2 className="text-xl font-extrabold text-ink">Attach files</h2>
        <p className="mt-1 text-sm text-muted">{lessonTitle}</p>
      </div>
      <ResourcePicker files={files} onChange={setFiles} existingCount={existingCount} />
      <div className="flex flex-wrap justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button disabled={files.length === 0} onClick={() => setUploading(true)}>
          {files.length > 1 ? `Upload ${files.length} files` : "Upload file"}
        </Button>
      </div>
    </div>
  );
}

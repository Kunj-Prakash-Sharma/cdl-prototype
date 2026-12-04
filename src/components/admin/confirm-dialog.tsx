"use client";

import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";

/**
 * Asks before something that matters (remove a lesson, delete for good, make a video live). Says what will happen in
 * `children`. `confirmText` turns it into type-to-confirm: the button stays off until the exact text is typed.
 * `onConfirm` returns an error message to show (the dialog stays open) or null on success (the dialog closes).
 * Mounted per open, so typed text and errors never carry over.
 */
export function ConfirmDialog({
  open,
  onClose,
  title,
  children,
  confirmLabel,
  danger = false,
  confirmText,
  onConfirm,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  danger?: boolean;
  confirmText?: string;
  onConfirm: () => Promise<string | null>;
}) {
  return (
    <Modal open={open} onClose={onClose} label={title} size="sm">
      {open && (
        <ConfirmBody
          title={title}
          confirmLabel={confirmLabel}
          danger={danger}
          confirmText={confirmText}
          onConfirm={onConfirm}
          onClose={onClose}
        >
          {children}
        </ConfirmBody>
      )}
    </Modal>
  );
}

function ConfirmBody({
  title,
  children,
  confirmLabel,
  danger,
  confirmText,
  onConfirm,
  onClose,
}: {
  title: string;
  children: ReactNode;
  confirmLabel: string;
  danger: boolean;
  confirmText?: string;
  onConfirm: () => Promise<string | null>;
  onClose: () => void;
}) {
  const [typed, setTyped] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matches = confirmText === undefined || typed.trim() === confirmText.trim();

  async function confirm() {
    if (!matches || pending) return;
    setPending(true);
    setError(null);
    try {
      const failure = await onConfirm();
      if (failure === null) return onClose();
      setError(failure);
    } catch {
      setError("Something went wrong on our side. Try again in a moment.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      className="flex flex-col gap-4 p-6 pr-14 sm:p-7 sm:pr-16"
      onSubmit={(e) => {
        e.preventDefault();
        void confirm();
      }}
    >
      <h2 className="text-xl font-extrabold text-ink">{title}</h2>
      <div className="text-base leading-relaxed text-body">{children}</div>
      {confirmText !== undefined && (
        <label className="flex flex-col gap-1.5 text-sm font-semibold text-ink">
          <span>
            Type{" "}
            <span className="rounded-md bg-brand-50 px-1.5 py-0.5 font-bold break-words text-brand-700 ring-1 ring-brand-200">
              {confirmText}
            </span>{" "}
            to confirm
          </span>
          <input
            data-autofocus
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            className="min-h-11 rounded-2xl border-[1.5px] border-line-strong bg-white px-4 text-base font-normal text-ink outline-none focus:border-brand-600"
          />
        </label>
      )}
      {error && (
        <p role="alert" className="text-sm font-medium text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          variant="secondary"
          onClick={onClose}
          disabled={pending}
          data-autofocus={confirmText === undefined ? "" : undefined}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          disabled={!matches || pending}
          className={danger ? "border-danger bg-danger hover:opacity-90" : undefined}
        >
          {pending ? "Working…" : confirmLabel}
        </Button>
      </div>
    </form>
  );
}

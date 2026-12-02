"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";

const SIX_DIGITS = /^\d{6}$/;

/** WebOTP (Android Chrome): not in TypeScript's DOM types yet. */
type OtpCredentialLike = { code?: string } | null;

/**
 * The "enter the 6-digit code" part of the phone login, shared by /login and the checkout popup (D102). The parent owns
 * the code, the sending and the checking; this draws the box, sends six digits on their own, and fills the code in by
 * itself where the phone allows it: `autocomplete="one-time-code"` on iOS, the WebOTP API on Android Chrome (only once
 * the SMS ends with the `@<domain> #<code>` line, see open-questions).
 */
export function OtpCodeStep({
  heading,
  code,
  onCodeChange,
  onSubmit,
  pending,
  error,
  resendIn,
  onResend,
  onChangeNumber,
  submitLabel = "Verify and log in",
}: {
  heading: React.ReactNode;
  code: string;
  onCodeChange: (code: string) => void;
  onSubmit: (code: string) => void;
  pending: boolean;
  error: string | null;
  /** Seconds until "Send a new code" shows. */
  resendIn: number;
  onResend: () => void;
  onChangeNumber: () => void;
  submitLabel?: string;
}) {
  const input = useRef<HTMLInputElement>(null);

  // The latest callbacks, for the WebOTP listener that is set up once.
  const latest = useRef({ onCodeChange, onSubmit, pending });
  useEffect(() => {
    latest.current = { onCodeChange, onSubmit, pending };
  });

  // Focus on arrival, and again after a wrong code (the parent clears the box and sets an error).
  useEffect(() => {
    input.current?.focus();
  }, [error]);

  useEffect(() => {
    if (!("OTPCredential" in window)) return;
    const abort = new AbortController();
    navigator.credentials
      .get({ otp: { transport: ["sms"] }, signal: abort.signal } as CredentialRequestOptions)
      .then((credential) => {
        const value = (credential as OtpCredentialLike)?.code;
        if (!value || !SIX_DIGITS.test(value) || latest.current.pending) return;
        latest.current.onCodeChange(value);
        latest.current.onSubmit(value);
      })
      .catch(() => {}); // dismissed, timed out or aborted: the learner types the code
    return () => abort.abort();
  }, []);

  const inputShell =
    "overflow-hidden rounded-[14px] border-[1.5px] border-line transition-colors focus-within:border-brand-600 focus-within:shadow-focus";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (SIX_DIGITS.test(code) && !pending) onSubmit(code);
      }}
    >
      {heading}

      <label htmlFor="code" className="sr-only">
        6-digit code
      </label>
      <input
        id="code"
        ref={input}
        name="code"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        placeholder="000000"
        value={code}
        onChange={(e) => {
          const value = e.target.value.replace(/\D/g, "").slice(0, 6);
          onCodeChange(value);
          if (value.length === 6 && !pending) onSubmit(value);
        }}
        className={`autofill-paper min-h-14 w-full text-center text-[22px] font-bold tracking-[0.4em] text-ink outline-none focus:border-brand-600 focus:shadow-focus ${inputShell} bg-paper`}
        aria-describedby={error ? "otp-error" : undefined}
      />

      {error && (
        <p id="otp-error" role="alert" className="mt-3 text-sm font-semibold text-danger">
          {error}
        </p>
      )}

      <Button
        type="submit"
        className="mt-5 w-full disabled:border-brand-200 disabled:bg-brand-200 disabled:opacity-100"
        disabled={code.length !== 6 || pending}
      >
        {pending ? "Checking…" : submitLabel}
      </Button>

      <button
        type="button"
        onClick={onChangeNumber}
        className="mt-1.5 inline-flex min-h-11 w-full cursor-pointer items-center justify-center gap-1.5 text-sm font-semibold text-brand-600 hover:text-brand-800"
      >
        <ArrowLeft className="size-4" aria-hidden /> Use a different number
      </button>

      <p className="mt-1 text-center text-sm text-muted">
        Did not get it?{" "}
        {resendIn > 0 ? (
          <span>Resend in {resendIn}s</span>
        ) : (
          <button
            type="button"
            onClick={onResend}
            disabled={pending}
            className="inline-flex min-h-11 cursor-pointer items-center font-semibold text-brand-600 hover:text-brand-800 disabled:opacity-50"
          >
            Send a new code
          </button>
        )}
      </p>
    </form>
  );
}

/** The resend cooldown: seconds left, counting down to zero once a second, and a setter to start it. */
export function useCountdown(): [number, (sec: number) => void] {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return [left, setLeft];
}

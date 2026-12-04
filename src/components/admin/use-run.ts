"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { CatalogErrorCode, CatalogResult } from "@/modules/catalog/types";
import { ERROR_TEXT } from "./lesson-errors";

/** Runs one admin action, then reloads the page data. Returns the error text, or null on success. */
export function useRun() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** `texts` replaces the lesson wording for actions on another subject (courses). */
  async function run(
    action: () => Promise<CatalogResult<object>>,
    texts: Partial<Record<CatalogErrorCode, string>> = ERROR_TEXT,
  ): Promise<boolean> {
    setPending(true);
    setError(null);
    try {
      const result = await action();
      if (result.ok) {
        router.refresh();
        return true;
      }
      setError(texts[result.code] ?? texts.unavailable ?? ERROR_TEXT.unavailable!);
    } catch {
      setError(texts.unavailable ?? ERROR_TEXT.unavailable!);
    } finally {
      setPending(false);
    }
    return false;
  }
  return { run, pending, error };
}

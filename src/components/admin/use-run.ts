"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { CatalogResult } from "@/modules/catalog/types";
import { ERROR_TEXT } from "./lesson-errors";

/** Runs one admin action, then reloads the page data. Returns the error text, or null on success. */
export function useRun() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(action: () => Promise<CatalogResult<object>>): Promise<boolean> {
    setPending(true);
    setError(null);
    try {
      const result = await action();
      if (result.ok) {
        router.refresh();
        return true;
      }
      setError(ERROR_TEXT[result.code] ?? ERROR_TEXT.unavailable!);
    } catch {
      setError(ERROR_TEXT.unavailable!);
    } finally {
      setPending(false);
    }
    return false;
  }
  return { run, pending, error };
}

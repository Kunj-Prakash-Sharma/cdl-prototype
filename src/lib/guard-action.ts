import { unstable_rethrow } from "next/navigation";
import { logger } from "@/lib/logger";

const UNKNOWN = { ok: false, code: "unknown" } as const;

/**
 * Runs a server action body. Expected failures are returned by the body as `{ ok: false, code }`; anything that still
 * throws becomes `fallback` (a fixed code, never a stack trace or SQL), and is logged without personal data. Without a
 * `fallback` the answer is `{ ok: false, code: "unknown" }`.
 * Next's own control flow (errors with a `NEXT_` digest, thrown by requireUser/requireAdmin, redirect, notFound) is
 * rethrown so Next can handle it.
 */
export async function guardAction<R>(name: string, run: () => Promise<R>, fallback: R): Promise<R>;
export async function guardAction<R>(name: string, run: () => Promise<R>): Promise<R | typeof UNKNOWN>;
export async function guardAction<R>(name: string, run: () => Promise<R>, fallback?: R): Promise<R | typeof UNKNOWN> {
  try {
    return await run();
  } catch (err) {
    if (err && typeof err === "object" && "digest" in err && String(err.digest).startsWith("NEXT_")) throw err;
    unstable_rethrow(err);
    logger.error("server action failed", {
      action: name,
      errorName: err instanceof Error ? err.name : "unknown",
      // Message only (no stack, no input): AWS/DB messages carry no personal data. Cut short to be safe.
      errorMessage: err instanceof Error ? err.message.slice(0, 300) : undefined,
      errorCause: err instanceof Error && err.cause instanceof Error ? err.cause.message.slice(0, 300) : undefined,
    });
    return arguments.length >= 3 ? (fallback as R) : UNKNOWN;
  }
}

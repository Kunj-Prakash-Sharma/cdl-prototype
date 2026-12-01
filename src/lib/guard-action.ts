import { unstable_rethrow } from "next/navigation";
import { logger } from "@/lib/logger";

const UNKNOWN = { ok: false, code: "unknown" } as const;

/**
 * Runs a server action's body so a crash never leaks details to the browser: it is logged and answered with
 * `{ ok: false, code: "unknown" }`. Next's own control-flow errors (the redirect in requireUser, notFound) are rethrown
 * for Next to handle.
 */
export async function guardAction<R>(what: string, run: () => Promise<R>): Promise<R | typeof UNKNOWN> {
  try {
    return await run();
  } catch (err) {
    unstable_rethrow(err);
    logger.error(`${what} action failed`, { error: err });
    return UNKNOWN;
  }
}

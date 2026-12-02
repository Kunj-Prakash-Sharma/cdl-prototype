// The Playwright `test` every e2e spec imports (instead of "@playwright/test"): the same API, but each page reveals
// React's streamed HTML at once instead of after React's batching delay.
//
// Why: a streamed Suspense boundary arrives in a hidden <div id="S:n">. React 19.2 does not move it into the page
// straight away: `$RC` queues it and `$RV` reveals the queue up to ~300ms later (to batch reveals). If hydration reaches
// the boundary in that window, React renders it into the page itself and the hidden copy stays until the timer fires.
// Users never see that copy (it is hidden), but every test id inside it matches twice, and a strict-mode locator fails
// at once. This happens after any full page load (goto, reload, the login redirect, a form submit), so it is fixed
// here for every page rather than in each test. Only the timing changes: the page ends up the same as without it.
import { test as base } from "@playwright/test";

export * from "@playwright/test";

/** The init script. A test that makes its own context (`browser.newContext()`) adds it with `context.addInitScript`. */
export function revealStreamedBoundariesAtOnce() {
  type ReactStreamGlobals = { $RB?: unknown[]; $RV?: (queue: unknown[]) => void };
  const w = window as unknown as ReactStreamGlobals;
  let completeBoundary: ((...args: unknown[]) => void) | undefined;
  Object.defineProperty(window, "$RC", {
    configurable: true,
    get: () => completeBoundary,
    // React's inline script assigns `$RC = function (...)`: wrap it so the queue it fills is revealed straight away.
    set(fn: (...args: unknown[]) => void) {
      completeBoundary = (...args: unknown[]) => {
        fn(...args);
        if (w.$RB?.length && typeof w.$RV === "function") w.$RV(w.$RB);
      };
    },
  });
}

export const test = base.extend({
  context: async ({ context }, provide) => {
    await context.addInitScript(revealStreamedBoundariesAtOnce);
    await provide(context);
  },
});

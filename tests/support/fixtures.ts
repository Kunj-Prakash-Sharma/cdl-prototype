// The Playwright `test` every e2e spec imports (instead of "@playwright/test"): the same API, plus a `page` that waits
// for React's streamed HTML to settle after each goto and reload.
//
// Why: a streamed Suspense boundary arrives in a hidden <div id="S:n"> that React reveals a little later (React 19.2
// batches reveals, up to ~300ms). If hydration reaches the boundary first, React renders it into the page itself and
// the hidden copy stays until the reveal timer removes it. Users never see it (it is hidden), but in that window every
// test id inside the boundary matches twice and a strict-mode locator fails at once.
import { test as base, type Page } from "@playwright/test";

export * from "@playwright/test";

/** Waits until no streamed Suspense segment is still waiting to be revealed. */
export async function streamSettled(page: Page): Promise<void> {
  await page.waitForFunction(() => !document.querySelector("div[hidden][id^='S:']"), undefined, { timeout: 10_000 });
}

export const test = base.extend({
  page: async ({ page }, provide) => {
    const goto = page.goto.bind(page);
    const reload = page.reload.bind(page);
    page.goto = async (...args) => {
      const response = await goto(...args);
      await streamSettled(page);
      return response;
    };
    page.reload = async (...args) => {
      const response = await reload(...args);
      await streamSettled(page);
      return response;
    };
    await provide(page);
  },
});

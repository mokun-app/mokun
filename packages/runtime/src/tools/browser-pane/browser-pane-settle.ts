/**
 * When a page has stopped changing. A click or a navigation returns long before
 * a single-page app has fetched and rendered what it asked for, so an answer
 * read right after it shows the shell. Settling is structural and general: the
 * network quiets (Playwright's lifecycle for a navigation, a request tracker
 * for an action), then the DOM stops mutating for a short window. Every wait is
 * bounded by the learned action deadline; a page that never settles (polling,
 * animation) simply stops being waited for.
 */

import type { Frame, Page, Request } from "playwright";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import { paneDeadlineMs } from "./browser-pane-deadline.js";
import { racePageRead } from "./browser-pane-page-state.js";

/**
 * A DOM that has not mutated for this long has finished the render a response
 * triggered (a framework commits one batch per frame; a few frames of silence
 * separate two batches from one).
 * @provenance design
 */
const DOM_QUIET_MS = 250;

/**
 * Re-check interval while requests are still in flight.
 * @provenance design
 */
const ACTIVITY_POLL_MS = 50;

/** Request kinds that carry a page's content; media and sockets stay open or are decoration. */
const CONTENT_REQUESTS: ReadonlySet<string> = new Set(["document", "fetch", "xhr", "script"]);

/** Resolves once `page` has had no child-list or text mutation for `quietMs`, or after `capMs`. */
function domQuietScript(quietMs: number, capMs: number): string {
  return `new Promise((resolve) => {
    const root = document.documentElement;
    let timer;
    const done = () => { observer.disconnect(); clearTimeout(timer); clearTimeout(cap); resolve(true); };
    const observer = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(done, ${quietMs}); });
    observer.observe(root, { childList: true, subtree: true, characterData: true });
    timer = setTimeout(done, ${quietMs});
    const cap = setTimeout(done, ${capMs});
  })`;
}

async function waitDomQuiet(page: Page, capMs: number): Promise<void> {
  if (capMs <= 0) return;
  try {
    // A page dialog freezes the page's timers, so the in-page cap cannot fire.
    await racePageRead(page.evaluate(domQuietScript(DOM_QUIET_MS, capMs)), capMs + DOM_QUIET_MS);
  } catch (error) {
    // The page navigated or closed under the probe: nothing left to wait for.
    noteSuppressedError("browser-pane-settle.dom-quiet", error, "probe");
  }
}

/** Content requests started since {@link watchPageActivity} and not yet answered. */
export interface PageActivity {
  /** Wait until the tracked requests are answered and the DOM is quiet, within `budgetMs`. */
  settle(budgetMs: number): Promise<void>;
  dispose(): void;
}

/** Start counting the page's in-flight content requests (call before the action that triggers them). */
export function watchPageActivity(page: Page): PageActivity {
  const inFlight = new Set<Request>();
  const begin = (request: Request): void => {
    if (CONTENT_REQUESTS.has(request.resourceType())) inFlight.add(request);
  };
  const end = (request: Request): void => {
    inFlight.delete(request);
  };
  page.on("request", begin);
  page.on("requestfinished", end);
  page.on("requestfailed", end);
  return {
    async settle(budgetMs) {
      const deadline = Date.now() + budgetMs;
      // An action that navigated: the new document first, then what it fetches.
      await page
        .waitForLoadState("domcontentloaded", { timeout: budgetMs })
        .catch((error: unknown) => {
          noteSuppressedError("browser-pane-settle.document", error, "probe");
        });
      while (inFlight.size > 0 && Date.now() < deadline) {
        await page.waitForTimeout(ACTIVITY_POLL_MS).catch((error: unknown) => {
          noteSuppressedError("browser-pane-settle.poll", error, "probe");
        });
      }
      await waitDomQuiet(page, deadline - Date.now());
    },
    dispose() {
      page.off("request", begin);
      page.off("requestfinished", end);
      page.off("requestfailed", end);
    }
  };
}

/**
 * Run `act`, then wait for what it triggered to land. The wait is half the
 * learned action deadline at most — a page that keeps a long poll open must not
 * make every click cost a full deadline.
 */
export async function withSettledActivity<T>(page: Page, act: () => Promise<T>): Promise<T> {
  const activity = watchPageActivity(page);
  try {
    const result = await act();
    await activity.settle(Math.round(paneDeadlineMs("action") / 2));
    return result;
  } finally {
    activity.dispose();
  }
}

/**
 * After a navigation reached `domcontentloaded`: the `load` event, then the
 * network quiet Playwright tracks since the navigation began, then a quiet DOM —
 * all inside one action deadline, so a polling page costs one wait, not three.
 */
export async function settleLoad(page: Page): Promise<void> {
  const deadline = Date.now() + paneDeadlineMs("action");
  for (const state of ["load", "networkidle"] as const) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return;
    await page.waitForLoadState(state, { timeout: remaining }).catch((error: unknown) => {
      noteSuppressedError(`browser-pane-settle.${state}`, error, "probe");
    });
  }
  await waitDomQuiet(page, deadline - Date.now());
}

/** A load Chromium gave up on ends in its own error page; only a cancelled one (`ERR_ABORTED`) leaves the old page. */
const ENDS_IN_ERROR_PAGE = /net::ERR_(?!ABORTED)/;

/**
 * Run `navigate` (goto, back, forward, reload) to its real end. A failed load
 * rejects some 25 ms before Chromium commits its error page, and that commit
 * cuts off a navigation started in between, also when it is tried again. The
 * failure is therefore passed on once the error page is there.
 */
export async function navigateToEnd<T>(page: Page, navigate: () => Promise<T>): Promise<T> {
  let committed = (): void => undefined;
  const errorPage = new Promise<void>((resolve) => {
    committed = resolve;
  });
  const onNavigated = (frame: Frame): void => {
    if (frame === page.mainFrame() && frame.url().startsWith("chrome-error:")) committed();
  };
  page.on("framenavigated", onNavigated);
  let giveUp: NodeJS.Timeout | undefined;
  try {
    return await navigate();
  } catch (error) {
    if (ENDS_IN_ERROR_PAGE.test(unknownErrorMessage(error))) {
      giveUp = setTimeout(committed, Math.round(paneDeadlineMs("action") / 2));
      await errorPage;
    }
    throw error;
  } finally {
    clearTimeout(giveUp);
    page.off("framenavigated", onNavigated);
  }
}

/** A read of an already-loaded page: only the DOM has to be quiet, for at most half the action deadline. */
export async function settleBeforeRead(page: Page): Promise<void> {
  await waitDomQuiet(page, Math.round(paneDeadlineMs("action") / 2));
}

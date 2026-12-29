import { availableParallelism } from "node:os";
import { overallVerifyBudgetMs } from "./browser-verify/playwright.js";
import { runBrowserVerifyCore, type OpenedVerifyRun } from "./browser-verify/run-core.js";
import { disposeWarmBrowser } from "./browser-verify/warm-session.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export type {
  BrowserVerifyClick,
  BrowserVerifyEvaluate,
  BrowserVerifyKeyboardAction,
  BrowserVerifyRunOptions
} from "./browser-verify/types.js";

/** Half the cores: a page that waits for its turn on the CPU misses the moment a check looks at. */
const MAX_RUNS_SIDE_BY_SIDE = Math.max(2, Math.floor(availableParallelism() / 2)); // @provenance derived
/** How long a hung page may take to close before the browser goes with it. */
const HUNG_PAGE_CLOSE_MS = 5_000; // @provenance prior

let running = 0;
const waiting: Array<() => void> = [];

async function takeTurn(): Promise<void> {
  if (running < MAX_RUNS_SIDE_BY_SIDE) running += 1;
  else await new Promise<void>((resolve) => waiting.push(resolve));
}

/** Hands the turn to the next run in line, or frees it. */
function passTurn(): void {
  const next = waiting.shift();
  if (next) next();
  else running -= 1;
}

/**
 * Ends a run its deadline gave up on. Its own page first: runs beside it share the warm browser and go on.
 * Only a browser that does not even close the page is closed itself.
 */
async function closeHungRun(opened: OpenedVerifyRun | undefined, warmKey?: string): Promise<void> {
  const closed = opened?.context?.close().then(
    () => true,
    () => false
  );
  if (warmKey && closed) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const givenUp = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), HUNG_PAGE_CLOSE_MS);
    });
    const done = await Promise.race([closed, givenUp]);
    clearTimeout(timer);
    if (done) return;
  }
  if (warmKey) {
    await disposeWarmBrowser(warmKey);
    return;
  }
  await opened?.browser.close().catch((error: unknown) => {
    noteSuppressedError("browser-verify-runner.closeHungRun", error, "best-effort");
  });
}

/**
 * Wall-clock guard around the verify run. Playwright's per-step timeouts don't
 * cover an unbounded hang — a page stuck in an infinite loop (an `evaluate` that
 * never returns), a load that never settles, or a wedged browser. Without an
 * overall deadline the tool call never returns, which strands the whole turn in
 * the `executing` phase (a broken app under test would hang verify forever and
 * trap the session). Race the run against a hard ceiling and force-close it so a
 * broken app is reported, not hung on. The clock starts with the run's turn.
 */
export async function runBrowserVerify(
  options: import("./browser-verify/types.js").BrowserVerifyRunOptions
): Promise<import("./browser-verify/types.js").BrowserVerifyRunResult> {
  await takeTurn();
  try {
    return await runWithinBudget(options);
  } finally {
    passTurn();
  }
}

async function runWithinBudget(
  options: import("./browser-verify/types.js").BrowserVerifyRunOptions
): Promise<import("./browser-verify/types.js").BrowserVerifyRunResult> {
  const overallTimeoutMs = overallVerifyBudgetMs(options);

  let opened: OpenedVerifyRun | undefined;
  let settled = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeout = new Promise<import("./browser-verify/types.js").BrowserVerifyRunResult>(
    (resolve) => {
      timer = setTimeout(() => {
        resolve({
          success: false,
          url: options.url,
          console_messages: [],
          console_errors: [],
          page_errors: [],
          evaluate_results: [],
          click_results: [],
          keyboard_results: [],
          playwright_available: true,
          error: `Browser verify timed out after ${Math.round(
            overallTimeoutMs / 1000
          )}s — the page never settled (possible infinite loop, failed load, or a stuck script). Fix the app so it loads, then re-run.`
        });
      }, overallTimeoutMs);
      timer.unref?.();
    }
  );

  try {
    return await Promise.race([
      runBrowserVerifyCore(options, (now) => {
        opened = now;
      }).then((result) => {
        settled = true;
        return result;
      }),
      timeout
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    // On timeout the core is still hanging on Playwright; force-close so
    // its page and process don't leak past the turn.
    if (!settled) await closeHungRun(opened, options.warmKey);
  }
}

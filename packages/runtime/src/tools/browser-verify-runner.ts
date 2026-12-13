import { overallVerifyBudgetMs } from "./browser-verify/playwright.js";
import { runBrowserVerifyCore } from "./browser-verify/run-core.js";
import { disposeWarmBrowser } from "./browser-verify/warm-session.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export type {
  BrowserVerifyClick,
  BrowserVerifyEvaluate,
  BrowserVerifyKeyboardAction,
  BrowserVerifyRunOptions
} from "./browser-verify/types.js";

type PlaywrightModule = typeof import("playwright");

/**
 * Wall-clock guard around the verify run. Playwright's per-step timeouts don't
 * cover an unbounded hang — a page stuck in an infinite loop (an `evaluate` that
 * never returns), a load that never settles, or a wedged browser. Without an
 * overall deadline the tool call never returns, which strands the whole turn in
 * the `executing` phase (a broken app under test would hang verify forever and
 * trap the session). Race the run against a hard ceiling and force-close the
 * browser so a broken app is reported, not hung on.
 */
export async function runBrowserVerify(
  options: import("./browser-verify/types.js").BrowserVerifyRunOptions
): Promise<import("./browser-verify/types.js").BrowserVerifyRunResult> {
  const overallTimeoutMs = overallVerifyBudgetMs(options);

  let browser: Awaited<ReturnType<PlaywrightModule["chromium"]["launch"]>> | undefined;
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
      runBrowserVerifyCore(options, (b) => {
        browser = b;
      }).then((result) => {
        settled = true;
        return result;
      }),
      timeout
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    // On timeout the core is still hanging on Playwright; force-close so the
    // chromium process and its page don't leak past the turn.
    if (!settled) {
      if (options.warmKey) {
        await disposeWarmBrowser(options.warmKey);
      } else {
        await browser?.close().catch((error: unknown) => {
          noteSuppressedError("browser-verify-runner.runBrowserVerify", error, "best-effort");
        });
      }
    }
  }
}

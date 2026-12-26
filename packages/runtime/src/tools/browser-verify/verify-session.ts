/**
 * A verify run's browser: acquiring it (warm pool or a fresh launch), the
 * guarded context, the page load, and the page adapter the interaction
 * runners drive. `createVerifyContext` is the one place verify opens a context,
 * next to the network guard that walls it.
 */

import {
  BROWSER_VERIFY_INFRA_MESSAGE,
  looksLikeBrowserInfrastructureError
} from "../../agent/evidence/browser-verify-infrastructure-failure.js";
import { ChromiumUnavailableError, launchChromiumEnsured } from "./chromium-install.js";
import type { BrowserVerifyPage } from "./evaluate.js";
import type { BrowserVerifyRunOptions, BrowserVerifyRunResult } from "./types.js";
import { verifyDeviceContext } from "./verify-device.js";
import { installVerifyNetworkGuard } from "./verify-network-guard.js";
import { acquireWarmBrowser } from "./warm-session.js";
import { reportToolProgress } from "../../display-catalog/tool-progress.js";
import { isTimeoutError } from "../../utils/deadline.js";
import { phrase } from "../../display-catalog/render-phrase.js";
import {
  describeCut,
  startLearnedDeadline,
  type LearnedDeadlineSpec
} from "../../utils/learned-deadline.js";
import { noteSuppressedError, unknownErrorMessage } from "../../utils/unknown-error.js";
import type { Browser, BrowserContext, Page } from "playwright";

type PlaywrightModule = typeof import("playwright");
type LaunchedBrowser = Awaited<ReturnType<PlaywrightModule["chromium"]["launch"]>>;

type StorageState = NonNullable<NonNullable<Parameters<Browser["newContext"]>[0]>["storageState"]>;

/** "page index.html" for a local verify URL — the port is noise on the rail. */
export function pageLabel(url: string): string {
  try {
    const { pathname } = new URL(url);
    const name = pathname.split("/").filter(Boolean).pop();
    return name ? `page ${decodeURIComponent(name)}` : "page";
  } catch (error) {
    noteSuppressedError("verify-session.pageLabel", error, "probe");
    return "page";
  }
}

/**
 * The one seam verify accepts shared browser state through: context creation.
 * A restored storageState seeds cookies + origins; the pane jar then overlays
 * its freshest cookies read-only (captureNow already flushed).
 */
export async function createVerifyContext(
  browser: Browser,
  options: BrowserVerifyRunOptions
): Promise<BrowserContext> {
  const context = await browser.newContext({
    ...(options.storageStateJson
      ? { storageState: JSON.parse(options.storageStateJson) as StorageState }
      : {}),
    ...(options.device ? verifyDeviceContext(options.device) : {}),
    ...(options.colorScheme ? { colorScheme: options.colorScheme } : {})
  });
  try {
    // Only ever beside the fake device's launch argument: without it the grant would open the real one.
    if (options.camera?.granted) {
      await context.grantPermissions(["camera", "microphone"], {
        origin: new URL(options.url).origin
      });
    }
    await installVerifyNetworkGuard(context, options.url);
    await options.applyState?.(context);
  } catch (error) {
    await context.close().catch((error: unknown) => {
      noteSuppressedError("verify-session.createVerifyContext", error, "best-effort");
    });
    throw error;
  }
  return context;
}

export async function loadVerifyPage(
  page: Page,
  url: string,
  navigation: number | LearnedDeadlineSpec,
  waitAfterLoadMs: number
): Promise<void> {
  reportToolProgress({ activity: phrase("progress.loading_page", { page: pageLabel(url) }) });
  const learned = typeof navigation === "number" ? undefined : startLearnedDeadline(navigation);
  try {
    await page.goto(url, {
      waitUntil: "domcontentloaded",
      timeout: learned?.deadline.ms ?? (navigation as number)
    });
    learned?.settle("ok");
  } catch (error) {
    if (error instanceof Error && isTimeoutError(error) && learned) {
      learned.settle("timeout");
      error.message = `${error.message} (${describeCut(learned.deadline)})`;
    } else learned?.settle("error");
    throw error;
  }
  if (waitAfterLoadMs > 0) await page.waitForTimeout(waitAfterLoadMs);
}

export function infrastructureResult(
  url: string,
  error: string,
  extras?: Partial<BrowserVerifyRunResult>
): BrowserVerifyRunResult {
  return {
    success: false,
    url,
    console_messages: [],
    console_errors: [],
    page_errors: [],
    evaluate_results: [],
    click_results: [],
    keyboard_results: [],
    playwright_available: false,
    failure_class: "infrastructure",
    error,
    install_hint: BROWSER_VERIFY_INFRA_MESSAGE,
    ...extras
  };
}

export function adaptPage(page: {
  evaluate: BrowserVerifyPage["evaluate"];
  waitForTimeout: (ms: number) => Promise<void>;
  click: (selector: string, options?: { timeout?: number; force?: boolean }) => Promise<void>;
  fill?: (selector: string, value: string, options?: { timeout?: number }) => Promise<void>;
  locator?: (selector: string) => {
    fill: (value: string, options?: { timeout?: number }) => Promise<void>;
    clear?: (options?: { timeout?: number }) => Promise<void>;
  };
  keyboard: BrowserVerifyPage["keyboard"];
  screenshot?: (options: { path: string; fullPage: boolean }) => Promise<unknown>;
  accessibility?: {
    snapshot: (options?: { interestingOnly?: boolean }) => Promise<unknown>;
  };
}): BrowserVerifyPage {
  return {
    evaluate: (fn, arg) => page.evaluate(fn, arg),
    waitForTimeout: (ms) => page.waitForTimeout(ms),
    click: (selector, options) => page.click(selector, options),
    fill: async (selector, value, options) => {
      if (page.locator) {
        const loc = page.locator(selector);
        if (options.clear !== false && loc.clear) {
          await loc.clear({ timeout: options.timeout }).catch((error: unknown) => {
            noteSuppressedError("verify-session.fill", error, "probe");
          });
        }
        await loc.fill(value, { timeout: options.timeout });
        return;
      }
      if (page.fill) {
        await page.fill(selector, value, { timeout: options.timeout });
        return;
      }
      throw new Error("page.fill is not available");
    },
    keyboard: page.keyboard,
    ...(page.screenshot ? { screenshot: (opts) => page.screenshot!(opts) } : {}),
    ...(page.accessibility ? { accessibility: page.accessibility } : {})
  };
}

/** The browser a run drives, and who must give it back. */
export type AcquiredBrowser =
  | { ok: true; browser: LaunchedBrowser; fromPool: boolean; owned: boolean }
  | { ok: false; result: BrowserVerifyRunResult };

/** A warm pooled browser when `warmKey` is set, else a fresh launch; an infrastructure failure becomes the result. */
export async function acquireVerifyBrowser(
  playwright: PlaywrightModule,
  url: string,
  warmKey: string | undefined,
  launchArgs: readonly string[]
): Promise<AcquiredBrowser> {
  reportToolProgress({ activity: phrase("progress.starting_browser") });
  if (warmKey) {
    try {
      const acquired = await acquireWarmBrowser(warmKey, launchArgs);
      return { ok: true, browser: acquired.browser, fromPool: acquired.fromPool, owned: false };
    } catch (warmError) {
      const message = unknownErrorMessage(warmError);
      if (looksLikeBrowserInfrastructureError(message)) {
        return { ok: false, result: infrastructureResult(url, message) };
      }
      throw warmError;
    }
  }
  try {
    const browser = await launchChromiumEnsured(
      playwright,
      { headless: true, args: [...launchArgs] },
      looksLikeBrowserInfrastructureError
    );
    return { ok: true, browser, fromPool: false, owned: true };
  } catch (launchError) {
    if (launchError instanceof ChromiumUnavailableError) {
      return { ok: false, result: infrastructureResult(url, launchError.message) };
    }
    throw launchError;
  }
}

/**
 * One browser verify run: open the browser and the page, drive the requested
 * checks, judge the console and the checks, shoot the screenshot, and shape the
 * result. The browser/page plumbing lives in `verify-session.ts`, the page
 * recording in `verify-page-capture.ts`, the verdict in `verify-judgement.ts`.
 */

import { describeVerifyFailure, markPostClick } from "./verify-failure.js";
import { runEvaluateItems, type BrowserVerifyPage } from "./evaluate.js";
import { NO_CAMERA_LAUNCH_ARGS } from "./fake-camera.js";
import {
  detectCanvasApp,
  runCanvasPointerProbe,
  runClickInteractions,
  runFillInteractions,
  runKeyboardInteractions
} from "./interactions.js";
import {
  BROWSER_VERIFY_INFRA_MESSAGE,
  looksLikeBrowserInfrastructureError
} from "../../agent/evidence/browser-verify-infrastructure-failure.js";
import { measureDeviceOverflow } from "./verify-device.js";
import { loadPlaywrightModule, verifyTimeouts } from "./playwright.js";
import { captureVerifyScreenshot } from "./screenshot.js";
import { captureStyleProbe } from "./style-probe.js";
import { deckResultInfo, openDeckSlide, probeDeck, type DeckSheets } from "./deck-sheet.js";
import type { BrowserVerifyRunOptions, BrowserVerifyRunResult } from "./types.js";
import { validateBrowserVerifyUrlResolved } from "./url-validation.js";
import { judgeVerifyRun, type VerifyVerdict } from "./verify-judgement.js";
import {
  attachPageDiagnostics,
  captureA11ySnapshot,
  collectCapturedErrors,
  createPageCapture,
  type PageCapture
} from "./verify-page-capture.js";
import {
  acquireVerifyBrowser,
  adaptPage,
  createVerifyContext,
  infrastructureResult,
  loadVerifyPage,
  pageLabel
} from "./verify-session.js";
import { releaseWarmBrowser } from "./warm-session.js";
import { reportToolProgress } from "../../display-catalog/tool-progress.js";
import { phrase } from "../../display-catalog/render-phrase.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";
import type { BrowserContext, Page } from "playwright";

type PlaywrightModule = typeof import("playwright");

/** What the interaction phase produced, in the order it ran. */
interface InteractionRun {
  seedResults: Awaited<ReturnType<typeof runEvaluateItems>>;
  evaluateResults: Awaited<ReturnType<typeof runEvaluateItems>>;
  styleCapture: Awaited<ReturnType<typeof captureStyleProbe>> | undefined;
  errorsBeforeClicks: string[];
  clickResults: Awaited<ReturnType<typeof runClickInteractions>>;
  fillResults: Awaited<ReturnType<typeof runFillInteractions>>;
  canvasPointerProbe: Awaited<ReturnType<typeof runCanvasPointerProbe>> | undefined;
  keyboardResults: Awaited<ReturnType<typeof runKeyboardInteractions>>["keyboardResults"];
  keyboardEvaluateResults: Awaited<
    ReturnType<typeof runKeyboardInteractions>
  >["keyboardEvaluateResults"];
  postClickEvaluateResults: Awaited<ReturnType<typeof runEvaluateItems>>;
  a11ySnapshot: string | undefined;
}

/** The rail line announcing how many checks run on the page. */
function reportCheckCount(options: BrowserVerifyRunOptions, url: string): void {
  const checkCount =
    (options.seedEvaluate?.length ?? 0) +
    (options.evaluate?.length ?? 0) +
    (options.clicks?.length ?? 0) +
    (options.fills?.length ?? 0) +
    (options.keyboard?.length ?? 0) +
    (options.postClickEvaluate?.length ?? 0);
  if (checkCount > 0) {
    reportToolProgress({
      activity: phrase("progress.running_checks_on", { count: checkCount, page: pageLabel(url) })
    });
  }
}

/** Drive the evaluate / click / fill / keyboard checks and gather what the page said meanwhile. */
async function runInteractions(
  page: Page,
  verifyPage: BrowserVerifyPage,
  options: BrowserVerifyRunOptions,
  timeoutMs: number,
  capture: PageCapture
): Promise<InteractionRun> {
  const seedResults = await runEvaluateItems(verifyPage, options.seedEvaluate);
  const evaluateResults = await runEvaluateItems(verifyPage, options.evaluate);

  const styleCapture = options.styleProbe ? await captureStyleProbe(page) : undefined;

  const errorsBeforeClicks = [
    ...new Set([
      ...capture.pageErrors,
      ...capture.consoleMessages
        .filter((msg) => msg.type === "error")
        .map((msg) => msg.text)
        .filter(Boolean)
    ])
  ];

  const clickResults = await runClickInteractions(verifyPage, options.clicks, timeoutMs);
  const fillResults = await runFillInteractions(verifyPage, options.fills, timeoutMs);

  const isCanvasApp = await detectCanvasApp(verifyPage);
  const canvasPointerProbe = isCanvasApp ? await runCanvasPointerProbe(verifyPage) : undefined;
  const { keyboardResults, keyboardEvaluateResults } = await runKeyboardInteractions(
    verifyPage,
    options.keyboard,
    isCanvasApp
  );

  const recheckAfterInteraction =
    options.recheckConsoleAfterClicks !== false &&
    ((options.clicks?.length ?? 0) > 0 ||
      (options.fills?.length ?? 0) > 0 ||
      (options.keyboard?.length ?? 0) > 0 ||
      canvasPointerProbe?.ran === true);
  if (recheckAfterInteraction) {
    await page.waitForTimeout(400);
  }

  const postClickEvaluateResults = await runEvaluateItems(verifyPage, options.postClickEvaluate);

  const a11ySnapshot = options.includeSnapshot ? await captureA11ySnapshot(verifyPage) : undefined;

  await collectCapturedErrors(page, capture);

  return {
    seedResults,
    evaluateResults,
    styleCapture,
    errorsBeforeClicks,
    clickResults,
    fillResults,
    canvasPointerProbe,
    keyboardResults,
    keyboardEvaluateResults,
    postClickEvaluateResults,
    a11ySnapshot
  };
}

/** Everything the result is shaped from. */
interface RunFacts {
  url: string;
  pageTitle: string | undefined;
  capture: PageCapture;
  run: InteractionRun;
  verdict: VerifyVerdict;
  warm: boolean;
  deckInfo: ReturnType<typeof deckResultInfo>;
  a11ySnapshot: string | undefined;
  deviceOverflow: Awaited<ReturnType<typeof measureDeviceOverflow>> | undefined;
  screenshotPath: string | undefined;
  sheets: DeckSheets | undefined;
}

function buildRunResult(facts: RunFacts): BrowserVerifyRunResult {
  const { url, capture, run, verdict } = facts;
  const { success, diagnosis } = verdict;
  return {
    success,
    url,
    ...(facts.pageTitle ? { page_title: facts.pageTitle } : {}),
    console_messages: capture.consoleMessages.slice(0, 40),
    console_errors: verdict.fatalConsoleErrors.slice(0, 20),
    ...(verdict.environmentConsoleErrors.length > 0
      ? { environment_console_noise: verdict.environmentConsoleErrors.slice(0, 20) }
      : {}),
    page_errors: capture.pageErrorDetails.slice(0, 20),
    ...(run.seedResults.length > 0 ? { seed_results: run.seedResults } : {}),
    evaluate_results: [
      ...run.evaluateResults,
      ...run.keyboardEvaluateResults,
      ...markPostClick(run.postClickEvaluateResults)
    ],
    click_results: run.clickResults,
    ...(run.fillResults.length > 0 ? { fill_results: run.fillResults } : {}),
    keyboard_results: run.keyboardResults,
    playwright_available: true,
    ...(facts.warm ? { warm_browser: true } : {}),
    ...(run.canvasPointerProbe ? { canvas_pointer_probe: run.canvasPointerProbe } : {}),
    ...(diagnosis.root_cause || diagnosis.collapsed_warnings.length > 0 ? { diagnosis } : {}),
    ...(facts.screenshotPath ? { screenshot_path: facts.screenshotPath } : {}),
    ...(facts.sheets ? { screenshot_paths: facts.sheets.paths } : {}),
    ...facts.deckInfo,
    ...(facts.a11ySnapshot ? { a11y_snapshot: facts.a11ySnapshot } : {}),
    ...(facts.deviceOverflow ? { device_overflow: facts.deviceOverflow } : {}),
    ...(run.styleCapture ? { style_capture: run.styleCapture } : {}),
    ...(verdict.postClickConsoleErrors.length > 0
      ? { post_click_console_errors: verdict.postClickConsoleErrors.slice(0, 20) }
      : {}),
    ...(success
      ? {}
      : {
          error:
            describeVerifyFailure({
              postInteractionConsole: verdict.postInteractionConsoleFailed,
              console: verdict.consoleFailed,
              evaluate: run.evaluateResults,
              click: run.clickResults,
              fill: run.fillResults,
              keyboard: run.keyboardResults,
              postEvaluate: run.postClickEvaluateResults
            }) ?? "Verification failed."
        })
  };
}

/** The result of a run that threw: what the page said so far, classed product or infrastructure. */
function failedRunResult(
  url: string,
  capture: PageCapture,
  error: unknown
): BrowserVerifyRunResult {
  const message = unknownErrorMessage(error);
  const infra = looksLikeBrowserInfrastructureError(message);
  return {
    success: false,
    url,
    console_messages: capture.consoleMessages.slice(0, 40),
    console_errors: [
      ...new Set([
        ...capture.pageErrors,
        ...capture.consoleMessages.filter((m) => m.type === "error").map((m) => m.text)
      ])
    ],
    page_errors: capture.pageErrorDetails.slice(0, 20),
    evaluate_results: [],
    click_results: [],
    keyboard_results: [],
    playwright_available: !infra,
    failure_class: infra ? "infrastructure" : "product",
    error: message,
    ...(infra ? { install_hint: BROWSER_VERIFY_INFRA_MESSAGE } : {})
  };
}

/** The warm browser this run may share. A browser keeps the camera it was started with, so each camera has its own. */
function warmPoolKey(options: BrowserVerifyRunOptions): string | undefined {
  const key = options.warmKey?.trim() || undefined;
  if (!key || !options.camera) return key;
  return options.camera.poolId ? `${key}::camera:${options.camera.poolId}` : undefined;
}

export async function runBrowserVerifyCore(
  options: BrowserVerifyRunOptions,
  onBrowser?: (browser: Awaited<ReturnType<PlaywrightModule["chromium"]["launch"]>>) => void
): Promise<BrowserVerifyRunResult> {
  const urlCheck = await validateBrowserVerifyUrlResolved(options.url);
  if (!urlCheck.ok) {
    return {
      success: false,
      url: options.url,
      console_messages: [],
      console_errors: [],
      page_errors: [],
      evaluate_results: [],
      click_results: [],
      keyboard_results: [],
      playwright_available: false,
      failure_class: "product",
      error: urlCheck.reason
    };
  }

  const playwright = await loadPlaywrightModule();
  if (!playwright) {
    return infrastructureResult(urlCheck.url, "Playwright is not installed in the Mokun runtime.");
  }

  const { navigation, timeoutMs, waitAfterLoadMs } = verifyTimeouts(options);
  const capture = createPageCapture();
  const warmKey = warmPoolKey(options);
  let browser: Awaited<ReturnType<PlaywrightModule["chromium"]["launch"]>> | undefined;
  let context: BrowserContext | undefined;
  let fromPool = false;
  let ownedBrowser = false;

  try {
    const acquired = await acquireVerifyBrowser(
      playwright,
      urlCheck.url,
      warmKey,
      options.camera?.launchArgs ?? NO_CAMERA_LAUNCH_ARGS
    );
    if (!acquired.ok) return acquired.result;
    ({ browser, fromPool } = acquired);
    ownedBrowser = acquired.owned;
    onBrowser?.(browser);
    context = await createVerifyContext(browser, options);
    const page = await context.newPage();

    await attachPageDiagnostics(page, capture);
    await loadVerifyPage(page, urlCheck.url, navigation, waitAfterLoadMs);
    const deviceOverflow = options.device ? await measureDeviceOverflow(page) : undefined;

    const verifyPage = adaptPage(page as Parameters<typeof adaptPage>[0]);
    const deck = await probeDeck(page, timeoutMs);
    const deckSlide =
      options.deckSlide !== undefined
        ? await openDeckSlide(page, deck, options.deckSlide)
        : undefined;

    reportCheckCount(options, urlCheck.url);
    const run = await runInteractions(page, verifyPage, options, timeoutMs, capture);
    const verdict = judgeVerifyRun(options, capture, run.errorsBeforeClicks, {
      evaluate: run.evaluateResults,
      postEvaluate: run.postClickEvaluateResults,
      click: run.clickResults,
      fill: run.fillResults,
      keyboard: run.keyboardResults
    });

    let screenshotPath: string | undefined;
    let sheets: DeckSheets | undefined;
    const wantShot =
      Boolean(options.screenshotPath) ||
      (!verdict.success && options.screenshotOnFail && Boolean(options.screenshotPathOnFail));
    const shotTarget = options.screenshotPath ?? options.screenshotPathOnFail;
    if (wantShot && shotTarget) {
      reportToolProgress({ activity: phrase("progress.taking_screenshot") });
      const shot = await captureVerifyScreenshot({
        page,
        verifyPage,
        context,
        deck,
        slideAsked: options.deckSlide !== undefined,
        deviceView: options.device !== undefined,
        target: shotTarget
      });
      screenshotPath = shot.path;
      sheets = shot.sheets;
    }

    const pageTitle = await page.title().catch(() => undefined);
    await context.close().catch(() => {});

    return buildRunResult({
      url: urlCheck.url,
      pageTitle,
      capture,
      run,
      verdict,
      warm: Boolean(fromPool || warmKey),
      deckInfo: deckResultInfo(deck, deckSlide, sheets),
      a11ySnapshot: run.a11ySnapshot,
      deviceOverflow,
      screenshotPath,
      sheets
    });
  } catch (error) {
    return failedRunResult(urlCheck.url, capture, error);
  } finally {
    // A throw (goto timeout) must not leave the pane's cookies alive in a pooled browser.
    await context?.close().catch(() => {});
    if (warmKey) {
      releaseWarmBrowser(warmKey);
    } else if (ownedBrowser) {
      await browser?.close().catch(() => {});
    }
  }
}

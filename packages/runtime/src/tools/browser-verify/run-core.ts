/**
 * One browser verify run: open the browser and the page, drive the requested
 * checks, judge the console and the checks, shoot the screenshot, and shape the
 * result. The browser/page plumbing lives in `verify-session.ts`, the page
 * recording in `verify-page-capture.ts`, the verdict in `verify-judgement.ts`, the
 * answered shape in `verify-run-result.ts`.
 */

import { runEvaluateItems, type BrowserVerifyPage } from "./evaluate.js";
import { NO_CAMERA_LAUNCH_ARGS } from "./fake-camera.js";
import {
  detectCanvasApp,
  runCanvasPointerProbe,
  runClickInteractions,
  runFillInteractions
} from "./interactions.js";
import { runKeyboardInteractions } from "./keyboard-interactions.js";
import { measureDeviceOverflow } from "./verify-device.js";
import { loadPlaywrightModule, verifyTimeouts } from "./playwright.js";
import { captureVerifyScreenshot } from "./screenshot.js";
import { captureStyleProbe } from "./style-probe.js";
import { deckResultInfo, openDeckSlide, probeDeck, type DeckSheets } from "./deck-sheet.js";
import {
  buildRunResult,
  failedRunResult,
  refusedUrlResult,
  type InteractionRun
} from "./verify-run-result.js";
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
import type { BrowserContext, Page } from "playwright";

type PlaywrightModule = typeof import("playwright");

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

/** The warm browser this run may share. A browser keeps the camera it was started with, so each camera has its own. */
function warmPoolKey(options: BrowserVerifyRunOptions): string | undefined {
  const key = options.warmKey?.trim() || undefined;
  if (!key || !options.camera) return key;
  return options.camera.poolId ? `${key}::camera:${options.camera.poolId}` : undefined;
}

/** The screenshot the run asked for, or the one a failed run keeps; nothing when neither applies. */
async function shootRunScreenshot(
  options: BrowserVerifyRunOptions,
  verdict: VerifyVerdict,
  {
    page,
    verifyPage,
    context,
    deck
  }: {
    page: Page;
    verifyPage: BrowserVerifyPage;
    context: BrowserContext;
    deck: Awaited<ReturnType<typeof probeDeck>>;
  }
): Promise<{ screenshotPath: string | undefined; sheets: DeckSheets | undefined }> {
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
  return { screenshotPath, sheets };
}

/** Everything done on the loaded page: the checks, the verdict, the screenshot, and the shaped result. */
async function checkLoadedPage(
  page: Page,
  context: BrowserContext,
  options: BrowserVerifyRunOptions,
  {
    url,
    timeoutMs,
    capture,
    warm
  }: { url: string; timeoutMs: number; capture: PageCapture; warm: boolean }
): Promise<BrowserVerifyRunResult> {
  const deviceOverflow = options.device ? await measureDeviceOverflow(page) : undefined;

  const verifyPage = adaptPage(page as Parameters<typeof adaptPage>[0]);
  const deck = await probeDeck(page, timeoutMs);
  const deckSlide =
    options.deckSlide !== undefined
      ? await openDeckSlide(page, deck, options.deckSlide)
      : undefined;

  reportCheckCount(options, url);
  const run = await runInteractions(page, verifyPage, options, timeoutMs, capture);
  const verdict = judgeVerifyRun(options, capture, run.errorsBeforeClicks, {
    evaluate: run.evaluateResults,
    postEvaluate: run.postClickEvaluateResults,
    click: run.clickResults,
    fill: run.fillResults,
    keyboard: run.keyboardResults
  });

  const { screenshotPath, sheets } = await shootRunScreenshot(options, verdict, {
    page,
    verifyPage,
    context,
    deck
  });

  const pageTitle = await page.title().catch(() => undefined);
  await context.close().catch(() => {});

  return buildRunResult({
    url,
    pageTitle,
    capture,
    run,
    verdict,
    warm,
    deckInfo: deckResultInfo(deck, deckSlide, sheets),
    a11ySnapshot: run.a11ySnapshot,
    deviceOverflow,
    screenshotPath,
    sheets
  });
}

/** What a run holds open, for the deadline that has to end it from outside. */
export interface OpenedVerifyRun {
  browser: Awaited<ReturnType<PlaywrightModule["chromium"]["launch"]>>;
  context?: BrowserContext;
}

export async function runBrowserVerifyCore(
  options: BrowserVerifyRunOptions,
  onOpen?: (opened: OpenedVerifyRun) => void
): Promise<BrowserVerifyRunResult> {
  const urlCheck = await validateBrowserVerifyUrlResolved(options.url);
  if (!urlCheck.ok) return refusedUrlResult(options.url, urlCheck.reason);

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
    onOpen?.({ browser });
    context = await createVerifyContext(browser, options);
    onOpen?.({ browser, context });
    const page = await context.newPage();

    await attachPageDiagnostics(page, capture);
    await loadVerifyPage(page, urlCheck.url, navigation, waitAfterLoadMs);
    return await checkLoadedPage(page, context, options, {
      url: urlCheck.url,
      timeoutMs,
      capture,
      warm: Boolean(fromPool || warmKey)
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

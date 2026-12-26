/**
 * The shape a browser verify run answers with: from the facts of a finished run,
 * from a refused address, or from a run that threw.
 */

import type { runEvaluateItems } from "./evaluate.js";
import type {
  runCanvasPointerProbe,
  runClickInteractions,
  runFillInteractions
} from "./interactions.js";
import type { runKeyboardInteractions } from "./keyboard-interactions.js";
import {
  BROWSER_VERIFY_INFRA_MESSAGE,
  looksLikeBrowserInfrastructureError
} from "../../agent/evidence/browser-verify-infrastructure-failure.js";
import type { deckResultInfo, DeckSheets } from "./deck-sheet.js";
import type { captureStyleProbe } from "./style-probe.js";
import type { measureDeviceOverflow } from "./verify-device.js";
import { describeVerifyFailure, markPostClick } from "./verify-failure.js";
import type { VerifyVerdict } from "./verify-judgement.js";
import type { PageCapture } from "./verify-page-capture.js";
import type { BrowserVerifyRunResult } from "./types.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

/** What the interaction phase produced, in the order it ran. */
export interface InteractionRun {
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

export function buildRunResult(facts: RunFacts): BrowserVerifyRunResult {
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
export function failedRunResult(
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

/** The result of a run whose address is refused: nothing was opened. */
export function refusedUrlResult(url: string, reason: string): BrowserVerifyRunResult {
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
    failure_class: "product",
    error: reason
  };
}

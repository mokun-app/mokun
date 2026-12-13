/**
 * The verdict of a verify run: which console errors are the page's own, which
 * are environment noise, what appeared only after interaction, and whether
 * every check held.
 */

import {
  isExceptionShapedConsoleText,
  partitionBrowserConsoleMessages,
  partitionInteractionConsoleErrors
} from "../browser-verify-console-policy.js";
import { buildVerifyDiagnosis } from "./diagnosis.js";
import type { BrowserVerifyRunOptions } from "./types.js";
import { fatalPageErrors, type PageCapture } from "./verify-page-capture.js";

type Outcome = { success: boolean };

/** What the run's checks reported, per kind. */
export interface CheckOutcomes {
  evaluate: readonly Outcome[];
  postEvaluate: readonly Outcome[];
  click: readonly Outcome[];
  fill: readonly Outcome[];
  keyboard: readonly Outcome[];
}

export interface VerifyVerdict {
  success: boolean;
  consoleFailed: boolean;
  postInteractionConsoleFailed: boolean;
  fatalConsoleErrors: string[];
  environmentConsoleErrors: string[];
  postClickConsoleErrors: string[];
  diagnosis: ReturnType<typeof buildVerifyDiagnosis>;
}

/** Judge a finished run: `errorsBeforeInteraction` is the error set seen before the first click. */
export function judgeVerifyRun(
  options: BrowserVerifyRunOptions,
  capture: PageCapture,
  errorsBeforeInteraction: readonly string[],
  outcomes: CheckOutcomes
): VerifyVerdict {
  const { consoleMessages, pageErrors, pageErrorDetails, browserNotices } = capture;
  const consoleErrors = [
    ...pageErrors,
    ...consoleMessages
      .filter(
        (msg) =>
          msg.type === "error" || (msg.type === "warning" && isExceptionShapedConsoleText(msg.text))
      )
      .map((msg) => msg.text)
      .filter(Boolean)
  ];
  const uniqueConsoleErrors = [...new Set(consoleErrors)];
  const { fatal: fatalConsoleErrors, environment: environmentConsoleErrors } =
    partitionBrowserConsoleMessages(uniqueConsoleErrors, { browserNotices });
  const { postInteraction: postClickConsoleErrors } = partitionInteractionConsoleErrors({
    fatalErrors: fatalConsoleErrors,
    errorsBeforeInteraction: [...errorsBeforeInteraction]
  });
  const diagnosis = buildVerifyDiagnosis({
    pageErrors: fatalPageErrors(pageErrorDetails, browserNotices),
    consoleErrors: fatalConsoleErrors,
    consoleWarnings: [
      ...consoleMessages
        .filter((msg) => msg.type === "warning")
        .map((msg) => msg.text)
        .filter(Boolean),
      ...environmentConsoleErrors
    ]
  });
  const consoleFailed = options.noConsoleErrors !== false && fatalConsoleErrors.length > 0;
  const postInteractionConsoleFailed =
    options.noConsoleErrors !== false && postClickConsoleErrors.length > 0;
  const checksFailed = [
    outcomes.evaluate,
    outcomes.postEvaluate,
    outcomes.click,
    outcomes.fill,
    outcomes.keyboard
  ].some((items) => items.some((item) => !item.success));
  return {
    success: !consoleFailed && !postInteractionConsoleFailed && !checksFailed,
    consoleFailed,
    postInteractionConsoleFailed,
    fatalConsoleErrors,
    environmentConsoleErrors,
    postClickConsoleErrors,
    diagnosis
  };
}

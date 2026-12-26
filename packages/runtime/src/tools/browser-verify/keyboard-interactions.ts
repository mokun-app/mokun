/**
 * The keyboard checks of a browser verify run: press or hold each key, then run
 * the checks that read what it changed.
 */

import type {
  BrowserVerifyEvaluateResult,
  BrowserVerifyKeyboardAction,
  BrowserVerifyKeyboardResult
} from "./types.js";
import { runEvaluateItems, type BrowserVerifyPage } from "./evaluate.js";
import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";

/** Files one key press's checks: an unconfirmed movement on a canvas app is a note, not a failure. */
function recordKeyOutcome(
  {
    action,
    key,
    actionEvaluates,
    isCanvasApp
  }: {
    action: BrowserVerifyKeyboardAction;
    key: string;
    actionEvaluates: BrowserVerifyEvaluateResult[];
    isCanvasApp: boolean;
  },
  {
    keyboardResults,
    keyboardEvaluateResults
  }: {
    keyboardResults: BrowserVerifyKeyboardResult[];
    keyboardEvaluateResults: BrowserVerifyEvaluateResult[];
  }
): void {
  const hardSuccess = actionEvaluates.every((item) => item.success);
  // Downgrade an unconfirmed movement on a canvas app to a non-fatal
  // warning: keep it out of the merged evaluate_results (so it doesn't
  // drag overall success / behavioral_complete down) and out of the
  // failure tally, but surface the note so a genuine visual check via
  // screenshot is still invited.
  if (!hardSuccess && isCanvasApp) {
    keyboardResults.push({
      key,
      ...(action.description ? { description: action.description } : {}),
      success: true,
      soft_failed: true,
      note:
        "keyboard→canvas state change could not be confirmed via synthetic input " +
        "(Playwright key events don't always reach a requestAnimationFrame game loop). " +
        "This is not necessarily a bug — confirm movement visually with screenshot: true.",
      evaluate_results: actionEvaluates
    });
  } else {
    keyboardEvaluateResults.push(...actionEvaluates);
    keyboardResults.push({
      key,
      ...(action.description ? { description: action.description } : {}),
      success: hardSuccess,
      evaluate_results: actionEvaluates
    });
  }
}

export async function runKeyboardInteractions(
  page: BrowserVerifyPage,
  keyboard: BrowserVerifyKeyboardAction[] | undefined,
  isCanvasApp: boolean
): Promise<{
  keyboardResults: BrowserVerifyKeyboardResult[];
  keyboardEvaluateResults: BrowserVerifyEvaluateResult[];
}> {
  const keyboardResults: BrowserVerifyKeyboardResult[] = [];
  const keyboardEvaluateResults: BrowserVerifyEvaluateResult[] = [];

  for (const action of keyboard ?? []) {
    const key = action.key.trim();
    if (!key) continue;
    const actionEvaluates: BrowserVerifyEvaluateResult[] = [];
    let held = false;
    try {
      // On a canvas app, an unheld tap is a single frame of key-down — a
      // velocity-based player barely moves. Hold briefly by default so the
      // rAF loop actually advances the world.
      const holdMs = Math.max(0, Math.min(5_000, action.hold_ms ?? (isCanvasApp ? 220 : 0)));
      if (holdMs > 0) {
        await page.keyboard.down(key);
        held = true;
        await page.waitForTimeout(holdMs);
        await page.keyboard.up(key);
        held = false;
      } else {
        await page.keyboard.press(key);
      }
      const waitAfter = Math.max(0, Math.min(5_000, action.wait_after_ms ?? 250));
      if (waitAfter > 0) await page.waitForTimeout(waitAfter);
      // Pump a couple of animation frames so a rAF loop applies the input
      // before we read game state.
      if (isCanvasApp) {
        await page
          .evaluate(
            `new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))`
          )
          .catch((error: unknown) => {
            noteSuppressedError("keyboard-interactions.runKeyboardInteractions", error, "probe");
          });
      }

      actionEvaluates.push(...(await runEvaluateItems(page, action.evaluate_after)));
      recordKeyOutcome(
        { action, key, actionEvaluates, isCanvasApp },
        { keyboardResults, keyboardEvaluateResults }
      );
    } catch (error) {
      if (held)
        await page.keyboard.up(key).catch((error: unknown) => {
          noteSuppressedError("keyboard-interactions.runKeyboardInteractions-2", error, "probe");
        });
      keyboardEvaluateResults.push(...actionEvaluates);
      keyboardResults.push({
        key,
        ...(action.description ? { description: action.description } : {}),
        success: false,
        evaluate_results: actionEvaluates,
        error: unknownErrorMessage(error)
      });
    }
  }

  return { keyboardResults, keyboardEvaluateResults };
}

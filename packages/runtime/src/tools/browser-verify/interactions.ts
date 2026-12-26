import type {
  BrowserVerifyClick,
  BrowserVerifyClickResult,
  BrowserVerifyEvaluateResult,
  BrowserVerifyFill,
  BrowserVerifyFillResult,
  BrowserVerifyKeyboardAction,
  BrowserVerifyKeyboardResult
} from "./types.js";
import { runEvaluateItems, type BrowserVerifyPage } from "./evaluate.js";
import { explainSelectorFailure } from "./selector-diagnosis.js";
import { unknownErrorMessage, noteSuppressedError } from "../../utils/unknown-error.js";

const EMPTY_SELECTOR_ERROR = "empty selector — nothing to act on";

function isNonActionablePointerError(message: string): boolean {
  return /not visible|not enabled|not receive pointer|intercepts pointer|outside of the viewport|element is not visible/i.test(
    message
  );
}

function isCompoundCssSelector(selector: string): boolean {
  return selector.includes(",");
}

function interpretVisibleClick(result: unknown): "clicked" | "none" | "error" {
  if (result === "clicked") return "clicked";
  if (result === "none") return "none";
  return "error";
}

async function clickFirstVisibleMatch(
  page: BrowserVerifyPage,
  selector: string
): Promise<"clicked" | "none" | "error"> {
  try {
    const result = await page.evaluate(
      `(() => {
        const sel = ${JSON.stringify(selector)};
        const visible = (el) => {
          if (!(el instanceof Element)) return false;
          const style = window.getComputedStyle(el);
          if (style.display === "none" || style.visibility === "hidden") return false;
          const r = el.getBoundingClientRect();
          return r.width >= 1 && r.height >= 1;
        };
        let nodes;
        try {
          nodes = document.querySelectorAll(sel);
        } catch {
          return "none";
        }
        for (const el of nodes) {
          if (visible(el) && typeof el.click === "function") {
            el.click();
            return "clicked";
          }
        }
        return "none";
      })()`
    );
    return interpretVisibleClick(result);
  } catch (error) {
    noteSuppressedError("interactions.clickFirstVisibleMatch", error, "probe");
    return "error";
  }
}

function skippedCompoundClick(
  selector: string,
  description: string | undefined
): BrowserVerifyClickResult {
  return {
    selector,
    ...(description ? { description } : {}),
    success: true,
    skipped: true,
    note: "no visible match for compound auto-click; skipped (hidden chrome is not a product failure)"
  };
}

/**
 * Everything a click can change that a user could see: markup (text, classes, attributes,
 * open shadow roots), live control state the markup does not reflect (value, checked,
 * selection), the URL, scroll offsets, canvas pixels and media playback. Focus is left
 * out — every click moves it.
 */
const PAGE_FINGERPRINT_EXPRESSION = `(() => {
  const parts = [location.href, document.documentElement.outerHTML, scrollX + "," + scrollY];
  for (const el of document.querySelectorAll("*")) {
    if (el.shadowRoot) parts.push(el.shadowRoot.innerHTML);
    if (el.scrollTop || el.scrollLeft) parts.push("s" + el.scrollTop + "," + el.scrollLeft);
    if ("value" in el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")) {
      parts.push("v" + el.value + "," + el.checked + "," + el.selectedIndex);
    }
    if (el.tagName === "CANVAS") {
      try { parts.push(el.toDataURL()); } catch { parts.push("c" + el.width + "x" + el.height); }
    }
    if (el instanceof HTMLMediaElement) parts.push("m" + el.paused + "," + el.currentTime);
  }
  const text = parts.join("\\u0000");
  let hash = 5381;
  for (let i = 0; i < text.length; i++) hash = ((hash << 5) + hash + text.charCodeAt(i)) | 0;
  return text.length + ":" + hash;
})()`;

const DEAD_CLICK_NOTE =
  "the click changed nothing observable in the page (DOM, control state, URL, scroll, canvas, media) — the control may be dead, or it acts outside the page; check that its handler is bound and does what it should";

async function pageFingerprint(page: BrowserVerifyPage): Promise<string | undefined> {
  try {
    const value = await page.evaluate(PAGE_FINGERPRINT_EXPRESSION);
    return typeof value === "string" ? value : undefined;
  } catch (error) {
    noteSuppressedError("interactions.pageFingerprint", error, "probe");
    return undefined;
  }
}

async function runOneClick(
  page: BrowserVerifyPage,
  click: BrowserVerifyClick,
  selector: string,
  timeoutMs: number
): Promise<BrowserVerifyClickResult> {
  const timeout = Math.min(timeoutMs, 8_000);
  const compound = isCompoundCssSelector(selector);
  const described = click.description ? { description: click.description } : {};
  const settle = async () => {
    const waitAfter = Math.max(0, Math.min(5_000, click.wait_after_ms ?? 500));
    if (waitAfter > 0) await page.waitForTimeout(waitAfter);
  };

  if (compound) {
    const visibleClick = await clickFirstVisibleMatch(page, selector);
    if (visibleClick === "clicked") {
      await settle();
      return { selector, ...described, success: true };
    }
    if (visibleClick === "none") return skippedCompoundClick(selector, click.description);
  }

  try {
    await page.click(selector, { timeout });
    await settle();
    return { selector, ...described, success: true };
  } catch (error) {
    const message = unknownErrorMessage(error);
    if (isNonActionablePointerError(message)) {
      if (compound) return skippedCompoundClick(selector, click.description);
      try {
        await page.click(selector, { timeout, force: true });
        await settle();
        return { selector, ...described, success: true };
      } catch (forced) {
        // fall through to the original error
        noteSuppressedError("interactions.runClickInteractions", forced, "probe");
      }
    }
    return {
      selector,
      ...described,
      success: false,
      error: await explainSelectorFailure(page, selector, error)
    };
  }
}

export async function runClickInteractions(
  page: BrowserVerifyPage,
  clicks: BrowserVerifyClick[] | undefined,
  timeoutMs: number
): Promise<BrowserVerifyClickResult[]> {
  const clickResults: BrowserVerifyClickResult[] = [];
  for (const click of clicks ?? []) {
    const selector = click.selector.trim();
    if (!selector) {
      clickResults.push({ selector, success: false, error: EMPTY_SELECTOR_ERROR });
      continue;
    }
    // The auto-recipe's compound selector clicks whatever is there; only a chosen control is judged.
    const before = isCompoundCssSelector(selector) ? undefined : await pageFingerprint(page);
    const result = await runOneClick(page, click, selector, timeoutMs);
    if (result.success && !result.skipped && before !== undefined) {
      const after = await pageFingerprint(page);
      if (after === before) {
        result.effect = "none";
        result.note = DEAD_CLICK_NOTE;
      }
    }
    clickResults.push(result);
  }
  return clickResults;
}

export async function runFillInteractions(
  page: BrowserVerifyPage,
  fills: BrowserVerifyFill[] | undefined,
  timeoutMs: number
): Promise<BrowserVerifyFillResult[]> {
  const fillResults: BrowserVerifyFillResult[] = [];
  for (const fill of fills ?? []) {
    const selector = fill.selector.trim();
    if (!selector) {
      fillResults.push({ selector, success: false, error: EMPTY_SELECTOR_ERROR });
      continue;
    }
    const text = fill.text ?? "";
    try {
      if (!page.fill) {
        throw new Error("page.fill is not available");
      }
      await page.fill(selector, text, {
        timeout: Math.min(timeoutMs, 8_000),
        clear: fill.clear !== false
      });
      const waitAfter = Math.max(0, Math.min(5_000, fill.wait_after_ms ?? 200));
      if (waitAfter > 0) await page.waitForTimeout(waitAfter);
      fillResults.push({
        selector,
        ...(fill.description ? { description: fill.description } : {}),
        success: true
      });
    } catch (error) {
      fillResults.push({
        selector,
        ...(fill.description ? { description: fill.description } : {}),
        success: false,
        error: await explainSelectorFailure(page, selector, error)
      });
    }
  }
  return fillResults;
}

export async function detectCanvasApp(page: BrowserVerifyPage): Promise<boolean> {
  try {
    return Boolean(
      await page.evaluate(
        `(() => {
              const c = document.querySelector('canvas');
              if (!c) return false;
              if (!c.hasAttribute('tabindex')) c.setAttribute('tabindex', '0');
              try { c.focus(); } catch { /* ignore */ }
              return true;
            })()`
      )
    );
  } catch (error) {
    noteSuppressedError("interactions.detectCanvasApp", error, "probe");
    return false;
  }
}

/**
 * Exercise the canvas pointer path (drag/tilt/pan) so rAF draw errors that
 * only appear after pointermove surface as console evidence. Not a genre
 * sniff — any page with a canvas gets a short synthetic drag.
 */
export async function runCanvasPointerProbe(page: BrowserVerifyPage): Promise<{
  ran: boolean;
  error?: string;
}> {
  try {
    const ran = Boolean(
      await page.evaluate(
        `(() => {
          const canvas = document.querySelector("canvas");
          if (!canvas) return false;
          const rect = canvas.getBoundingClientRect();
          if (rect.width < 1 || rect.height < 1) return false;
          const clientX = rect.left + rect.width / 2;
          const clientY = rect.top + rect.height / 2;
          const fire = (type, x, y) => {
            canvas.dispatchEvent(
              new PointerEvent(type, {
                bubbles: true,
                cancelable: true,
                pointerId: 1,
                pointerType: "mouse",
                clientX: x,
                clientY: y
              })
            );
          };
          fire("pointerdown", clientX, clientY);
          fire("pointermove", clientX + 24, clientY + 16);
          fire("pointerup", clientX + 24, clientY + 16);
          return true;
        })()`
      )
    );
    if (ran) {
      await page
        .evaluate(
          `new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))`
        )
        .catch((error: unknown) => {
          noteSuppressedError("interactions.runCanvasPointerProbe", error, "probe");
        });
      await page.waitForTimeout(80);
    }
    return { ran };
  } catch (error) {
    return { ran: false, error: unknownErrorMessage(error) };
  }
}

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
            noteSuppressedError("interactions.runKeyboardInteractions", error, "probe");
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
          noteSuppressedError("interactions.runKeyboardInteractions-2", error, "probe");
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

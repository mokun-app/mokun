/**
 * The `wait` action: for a text to be visible, or a plain pause. Both end at
 * once when the turn is aborted.
 */

import type { Page } from "playwright";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { capBrowserPaneUrl } from "./browser-pane-url-redaction.js";
import { renderedTextScript, frameValue } from "./browser-pane-page-text.js";
import { PROBE_RACE_MS, racePageRead } from "./browser-pane-page-state.js";
import { paneDeadlineMs } from "./browser-pane-deadline.js";
import { currentToolCallSignal, scaleToolBudget } from "../../utils/tool-call-context.js";
import { describeBrowserPaneTarget } from "./browser-pane-targets.js";
import { capText, conciseError } from "./browser-pane-text.js";
import type { PaneActionOutcome } from "./browser-pane-actions.js";

/**
 * How long the fixed pause waits for the page to settle into its load state afterwards. The wait
 * is best effort and its timeout is swallowed, so the value only bounds a page that never loads;
 * it stays out of the learned action classes so a swallowed cut does not widen them.
 * @provenance cap
 */
const LOAD_SETTLE_TIMEOUT_MS = 2_000;

/**
 * How much of the visible page text a failed wait quotes, in Latin-character
 * equivalents at the default window.
 * @provenance cap
 */
const STALL_TEXT_CHARS = 160;

/**
 * Pause between two looks at the page's text.
 * @provenance design
 */
const TEXT_POLL_MS = 120;

const STOPPED = "Stopped: the turn was cancelled.";

/** How long a `wait` lasts at most: the text timeout, or the plain pause. */
export function waitDurationMs(options: { text?: string; ms?: number }): number {
  return options.text?.trim()
    ? Math.max(500, Math.min(30_000, options.ms ?? 10_000))
    : Math.max(100, Math.min(10_000, options.ms ?? 1_000));
}

/** The whole `wait` an action may take, with the page work around it. */
export function waitBudgetMs(options: { text?: string; ms?: number }): number {
  return paneDeadlineMs("navigate") + waitDurationMs(options);
}

/** Resolves after `ms`, or at once when `signal` aborts. */
function pause(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    if (signal?.aborted) done();
    else signal?.addEventListener("abort", done, { once: true });
  });
}

/** Whether any frame of the page shows the text right now; frames added since the last look count. */
async function anyFrameShows(page: Page, script: string): Promise<boolean> {
  const looks = page
    .frames()
    .map(async (frame) => (await frameValue<boolean>(frame, script, PROBE_RACE_MS)) === true);
  return await new Promise<boolean>((resolve) => {
    let pending = looks.length;
    if (pending === 0) resolve(false);
    for (const look of looks) {
      void look.then((shown) => {
        pending -= 1;
        if (shown || pending === 0) resolve(shown);
      });
    }
  });
}

/** One loop over the page's current frames until the text shows, time runs out or the turn is aborted. */
async function waitForVisibleText(
  page: Page,
  text: string,
  timeoutMs: number,
  signal: AbortSignal | undefined
): Promise<void> {
  const script = renderedTextScript(text);
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (signal?.aborted) throw new Error(STOPPED);
    if (await anyFrameShows(page, script)) return;
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw new Error(`Timeout ${timeoutMs}ms exceeded waiting for the text.`);
    await pause(Math.min(TEXT_POLL_MS, remaining), signal);
  }
}

export async function waitOnPage(
  page: Page,
  options: { text?: string; ms?: number }
): Promise<PaneActionOutcome> {
  const text = options.text?.trim();
  const signal = currentToolCallSignal();
  try {
    if (text) {
      await waitForVisibleText(page, text, waitDurationMs(options), signal);
      return { ok: true, label: `Waited for ${describeBrowserPaneTarget({ text })}` };
    }
    const ms = waitDurationMs(options);
    await pause(ms, signal);
    if (signal?.aborted) throw new Error(STOPPED);
    await page
      .waitForLoadState("load", { timeout: LOAD_SETTLE_TIMEOUT_MS })
      .catch((error: unknown) => {
        noteSuppressedError("browser-pane-wait.pause", error, "probe");
        return undefined;
      });
    return { ok: true, label: `Waited ${ms} ms` };
  } catch (error) {
    return {
      ok: false,
      error: `Wait failed: ${conciseError(error)}${await pageStallSuffix(page)}`
    };
  }
}

/**
 * Title / URL / document.readyState and the start of the visible text when a
 * wait fails: a timeout with no page context leaves the model guessing whether
 * the text never rendered or the page never finished loading. Every read is
 * raced and swallows its own error — the diagnostic must never throw or hang
 * on an already-wedged page.
 */
async function pageStallSuffix(page: Page): Promise<string> {
  const parts: string[] = [];
  try {
    parts.push(`url=${capBrowserPaneUrl(page.url())}`);
  } catch (error) {
    noteSuppressedError("browser-pane-wait.stall-suffix-url", error, "probe");
  }
  const title = await racePageRead(
    page.title().catch((error: unknown) => {
      noteSuppressedError("browser-pane-wait.stall-title", error, "probe");
      return "";
    })
  );
  if (title) parts.push(`title="${title}"`);
  // A string expression runs in the page context without DOM types in this
  // compilation unit (the same shape render-export.ts uses for its scripts).
  const readyState = await racePageRead(
    page.evaluate<string>("document.readyState").catch((error: unknown) => {
      noteSuppressedError("browser-pane-wait.stall-ready", error, "probe");
      return "";
    })
  );
  if (readyState) parts.push(`readyState=${readyState}`);
  const visible = await racePageRead(
    page
      .evaluate<string>("document.body ? document.body.innerText : ''")
      .catch((error: unknown) => {
        noteSuppressedError("browser-pane-wait.stall-text", error, "probe");
        return "";
      })
  );
  const start = capText(
    (visible ?? "").replace(/\s+/g, " ").trim(),
    scaleToolBudget(STALL_TEXT_CHARS)
  );
  if (start.text) parts.push(`page text begins "${start.text}${start.truncated ? "…" : ""}"`);
  return parts.length > 0 ? ` (${parts.join(", ")})` : "";
}

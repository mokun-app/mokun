/**
 * What a verify run records from the page: console messages, page errors
 * (Playwright events plus the init script's captured ones), browser-raised
 * notices, and the accessibility snapshot.
 */

import {
  A11Y_SNAPSHOT_EXPRESSION,
  formatA11ySnapshot,
  type A11ySnapshotNode
} from "./a11y-snapshot.js";
import {
  partitionBrowserConsoleMessages,
  BROWSER_GENERATED_LOG_SOURCES
} from "../browser-verify-console-policy.js";
import { type BrowserVerifyPage } from "./evaluate.js";
import { compactStack, normalizeConsoleLocation, parseStackLocation } from "./page-utils.js";
import type { BrowserConsoleMessage, BrowserPageError } from "./types.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { Page } from "playwright";

/** The page's output, filled while the run goes on. */
export interface PageCapture {
  consoleMessages: BrowserConsoleMessage[];
  pageErrors: string[];
  pageErrorDetails: BrowserPageError[];
  browserNotices: Set<string>;
}

export function createPageCapture(): PageCapture {
  return { consoleMessages: [], pageErrors: [], pageErrorDetails: [], browserNotices: new Set() };
}

export async function captureA11ySnapshot(
  verifyPage: BrowserVerifyPage
): Promise<string | undefined> {
  try {
    if (verifyPage.accessibility?.snapshot) {
      const tree = (await verifyPage.accessibility.snapshot({
        interestingOnly: true
      })) as A11ySnapshotNode | null;
      return formatA11ySnapshot(tree);
    }
  } catch (error) {
    noteSuppressedError("verify-page-capture.captureA11ySnapshot#1", error, "probe");
  }
  try {
    const fallback = await verifyPage.evaluate(A11Y_SNAPSHOT_EXPRESSION);
    if (typeof fallback === "string" && fallback.trim()) return fallback.trim().slice(0, 3_500);
  } catch (error) {
    noteSuppressedError("verify-page-capture.captureA11ySnapshot#2", error, "probe");
  }
  return undefined;
}

/** Errors the page's init script captured (unhandled rejections and `error` events) that the Playwright events missed. */
export async function collectCapturedErrors(page: Page, capture: PageCapture): Promise<void> {
  const { pageErrors, pageErrorDetails } = capture;
  try {
    const captured = await page.evaluate<
      Array<{
        message: string;
        stack?: string;
      }>
    >("window.__mokunCaptured || []");
    for (const c of captured) {
      if (!c?.message || pageErrors.includes(c.message)) continue;
      pageErrors.push(c.message);
      const stack = compactStack(c.stack);
      const location = parseStackLocation(c.stack);
      pageErrorDetails.push({
        message: c.message,
        ...(stack ? { stack } : {}),
        ...(location ? { location } : {})
      });
    }
  } catch (error) {
    // page may already be closed
    noteSuppressedError("verify-page-capture.collectCapturedErrors", error, "probe");
  }
}

/** Collects the texts of console messages the browser raised itself, by their CDP log source. */
async function recordBrowserNotices(page: Page, notices: Set<string>): Promise<void> {
  try {
    const cdp = await page.context().newCDPSession(page);
    cdp.on("Log.entryAdded", (event) => {
      const entry = event.entry;
      if (BROWSER_GENERATED_LOG_SOURCES.has(entry.source) && entry.text) notices.add(entry.text);
    });
    await cdp.send("Log.enable");
  } catch (error) {
    noteSuppressedError("verify-page-capture.recordBrowserNotices", error, "best-effort");
  }
}

/** Records the page's console, `pageerror` events and unhandled errors/rejections from before its own scripts run. */
export async function attachPageDiagnostics(page: Page, capture: PageCapture): Promise<void> {
  const { consoleMessages, pageErrors, pageErrorDetails, browserNotices } = capture;
  await recordBrowserNotices(page, browserNotices);
  await page.addInitScript(`(() => {
    window.__mokunCaptured = [];
    const push = (message, stack) => {
      if (!message) return;
      window.__mokunCaptured.push({ message: String(message).slice(0, 500), stack: stack ? String(stack).slice(0, 2000) : undefined });
    };
    window.addEventListener('unhandledrejection', (e) => {
      const r = e && e.reason;
      push('Unhandled promise rejection: ' + ((r && r.message) || r), r && r.stack);
    });
    window.addEventListener('error', (e) => {
      if (e && e.error) push(e.error.message, e.error.stack);
      else if (e && e.message) push(e.message, (e.filename ? e.filename + ':' + e.lineno + ':' + e.colno : undefined));
    });
  })();`);

  page.on("console", (msg) => {
    const location = normalizeConsoleLocation(msg.location());
    consoleMessages.push({
      type: msg.type(),
      text: msg.text(),
      ...(location ? { location } : {})
    });
  });
  page.on("pageerror", (error) => {
    const stack = compactStack(error.stack);
    const location = parseStackLocation(error.stack);
    pageErrors.push(error.message);
    pageErrorDetails.push({
      message: error.message,
      ...(stack ? { stack } : {}),
      ...(location ? { location } : {})
    });
    consoleMessages.push({
      type: "error",
      text: error.message,
      ...(location ? { location } : {})
    });
  });
}

/** The page errors that are the page's own: not browser notices, not environment noise. */
export function fatalPageErrors(
  details: readonly BrowserPageError[],
  browserNotices: ReadonlySet<string>
): BrowserPageError[] {
  return details.filter(
    (e) => partitionBrowserConsoleMessages([e.message], { browserNotices }).fatal.length > 0
  );
}

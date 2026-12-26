import type { Page } from "playwright";
import type { BrowserPaneCookieJar } from "./browser-pane-cookie-jar.js";
import type { ActionChanges } from "./browser-pane-action-watch.js";
import { redactBrowserPaneUrl } from "./browser-pane-url-redaction.js";
import type { BrowserPaneLocalFiles } from "./browser-pane-local-files.js";
import {
  conciseError,
  settleLoad,
  stepPageHistory,
  withPaneDeadline,
  type PageHistoryDirection,
  type PaneActionOutcome
} from "./browser-pane-actions.js";
import { navigateToEnd } from "./browser-pane-settle.js";
import { CRASHED_TAB_MESSAGE, letGoMessage } from "./browser-pane-agent-guard.js";
import type { BrowserPaneDrive } from "./browser-pane-drive.js";
import type { BrowserPaneIntentTracker } from "./browser-pane-intent.js";
import { captureRegionPng, captureViewportPng } from "./browser-pane-emulation.js";
import type { BrowserPanePageSession } from "./browser-pane-page-session.js";
import { currentToolCallSignal } from "../../utils/tool-call-context.js";
import type { BrowserPaneDownload } from "./browser-pane-downloads.js";
import type { PickedElement } from "./browser-pane-picked-element.js";
import { pngDimensions } from "./browser-pane-screencast.js";
import { zoomedScreenshot, type BrowserPaneZoomOptions } from "./browser-pane-zoom.js";
import type {
  BrowserPaneActionResult,
  BrowserPaneCertificateWarning,
  BrowserPanePickResult,
  BrowserPaneRegion,
  BrowserPaneState,
  BrowserPaneViewport
} from "./browser-pane-types.js";

/**
 * Pure pieces of `BrowserPaneHost` kept beside it: the state a client reads
 * and one history step's outcome (the host refreshes, records and answers).
 */

/**
 * `lastAction.ageMs` is sent while the action is this recent: twice the 4 s a
 * client shows its caption, so a slow hop still finds it. An older action
 * carries only `at`; an age that kept changing would make every state build
 * differ from the last.
 * @provenance derived
 */
const LAST_ACTION_AGE_MAX_MS = 8_000;

export function paneStateOf(
  session: BrowserPanePageSession,
  fields: {
    url: string;
    viewport: BrowserPaneViewport;
    picking: boolean;
    revealSeq: number;
    lastAction: BrowserPaneState["lastAction"];
    cookies: BrowserPaneCookieJar | undefined;
    certificate: BrowserPaneCertificateWarning | undefined;
    downloads: BrowserPaneDownload[];
    agentActing: boolean;
    intent: BrowserPaneIntentTracker;
    drive: BrowserPaneDrive;
    faviconOf: (url: string) => string | undefined;
  }
): BrowserPaneState {
  const prompt = session.prompts.current(session.page);
  const loadError = session.loadErrors.of(session.page);
  const { lastAction } = fields;
  const logRevision = session.logsOf()?.logs.revision ?? 0;
  const age = lastAction ? Date.now() - lastAction.at : 0;
  const tabs = session.tabs().map((tab) => {
    const favicon = fields.faviconOf(tab.url);
    return favicon ? { ...tab, favicon } : tab;
  });
  const intent = fields.intent.view(session.page);
  return {
    url: fields.url,
    title: session.title,
    loading: session.loading,
    canGoBack: session.canGoBack,
    canGoForward: session.canGoForward,
    viewport: { ...fields.viewport },
    ...(session.emulation ? { emulation: { ...session.emulation } } : {}),
    tabs,
    ...(fields.picking ? { picking: true } : {}),
    ...(prompt ? { prompt } : {}),
    ...(fields.certificate ? { certificate: fields.certificate } : {}),
    ...(fields.downloads.length > 0 ? { downloads: fields.downloads } : {}),
    ...(fields.revealSeq > 0 ? { revealSeq: fields.revealSeq } : {}),
    ...(lastAction
      ? { lastAction: { ...lastAction, ...(age <= LAST_ACTION_AGE_MAX_MS ? { ageMs: age } : {}) } }
      : {}),
    ...(fields.agentActing ? { agentActing: true as const } : {}),
    ...(fields.agentActing ? agentTab(tabs) : {}),
    ...(intent ? { agentIntent: intent } : {}),
    ...(fields.drive.driving ? { userDriving: true as const } : {}),
    ...(logRevision > 0 ? { logRevision } : {}),
    ...(session.zoom !== 1 ? { zoom: session.zoom } : {}),
    ...(loadError ? { loadError: { ...loadError } } : {}),
    ...(fields.cookies
      ? {
          cookieImport: fields.cookies.offerPending() ? ("offer" as const) : ("available" as const)
        }
      : {})
  };
}

/** The tab the agent works in is the active one. */
function agentTab(tabs: BrowserPaneState["tabs"]): { agentTabId?: string } {
  const active = tabs.find((tab) => tab.active);
  return active ? { agentTabId: active.id } : {};
}

/**
 * The session's active tab goes to `url` (a crashed tab is swapped for a fresh
 * page first); `takeRefusal` names why the network guard cancelled it, if it did.
 */
export async function gotoPage(
  session: BrowserPanePageSession,
  url: string,
  takeRefusal: () => string | undefined
): Promise<Pick<BrowserPaneActionResult, "ok" | "detail" | "error">> {
  try {
    if (session.activeCrashed) await session.replaceCrashedActive();
    const { page } = session;
    const response = await withPaneDeadline("navigate", (timeout) =>
      navigateToEnd(page, () => page.goto(url, { waitUntil: "domcontentloaded", timeout }))
    );
    await settleLoad(page);
    const status = response?.status();
    return status !== undefined && status >= 400
      ? { ok: true, detail: `The server answered HTTP ${status}.` }
      : { ok: true };
  } catch (error) {
    const refusal = takeRefusal();
    noteNavigationFailure(session, url, refusal, error);
    return { ok: false, error: refusal ?? `Navigation failed: ${conciseError(error)}` };
  }
}

/**
 * What the page shows for a navigation that failed: the network guard's
 * refusal, else what Chromium reported (kept when it already did), else the
 * failure itself (a timeout). A navigation the user stopped is no failure. A
 * refused navigation is over and never fires `load`, so the tab stops loading.
 */
function noteNavigationFailure(
  session: BrowserPanePageSession,
  url: string,
  refusal: string | undefined,
  error: unknown
): void {
  const { page, loadErrors } = session;
  if (refusal) {
    loadErrors.fail(page, { url, message: refusal });
    session.loading = false;
  } else if (!loadErrors.of(page) && !conciseError(error).includes("ERR_ABORTED")) {
    loadErrors.fail(page, { url, message: `The page could not be loaded: ${conciseError(error)}` });
  }
}

/**
 * An agent action on the active tab, bounded by `budgetMs` and the turn's abort
 * signal; a dialog it opens leaves the page waiting on the user.
 */
export async function runPaneAction(
  session: BrowserPanePageSession,
  run: (page: Page, session: BrowserPanePageSession) => Promise<PaneActionOutcome>,
  budgetMs: number
): Promise<PaneActionOutcome> {
  if (session.activeCrashed) return { ok: false, error: CRASHED_TAB_MESSAGE };
  const signal = currentToolCallSignal();
  try {
    const done = await session.untilBlocked(run(session.page, session), {
      timeoutMs: budgetMs,
      ...(signal ? { signal } : {})
    });
    if (done.settled) return done.value;
    return done.reason === "dialog"
      ? { ok: true, detail: "The page opened a dialog and waits for the user's answer." }
      : { ok: false, error: letGoMessage(done.reason, session, budgetMs) };
  } catch (error) {
    return { ok: false, error: session.activeCrashed ? CRASHED_TAB_MESSAGE : conciseError(error) };
  }
}

const RESUBMIT_HELD_MESSAGE =
  "Nothing was sent. This step would submit a form a second time, so an order, payment or message could repeat. Open the page you want with navigate.";

/** Back / forward / reload on the session's page, as the host answers it. */
export async function historyStep(
  session: BrowserPanePageSession,
  direction: PageHistoryDirection,
  options: { bypassCache?: boolean; holdResubmits?: boolean } = {}
): Promise<{ ok: boolean; error?: string }> {
  try {
    if (direction === "reload" && session.activeCrashed) {
      return await gotoPage(session, session.page.url(), () => undefined);
    }
    const step = await withPaneDeadline("navigate", (timeoutMs) =>
      stepPageHistory(session.page, direction, timeoutMs, options)
    );
    if (step === "moved") return { ok: true };
    session.loading = false;
    if (step === "resubmit") return { ok: false, error: RESUBMIT_HELD_MESSAGE };
    return {
      ok: false,
      error: direction === "back" ? "There is no previous page." : "There is no next page."
    };
  } catch (error) {
    return { ok: false, error: `Navigation failed: ${conciseError(error)}` };
  }
}

/** Select or close a tab of the session, as the host answers it. */
export async function tabStep(
  session: BrowserPanePageSession,
  id: string,
  kind: "select" | "close"
): Promise<{ ok: boolean; error?: string }> {
  try {
    const found = kind === "select" ? await session.selectTab(id) : await session.closeTab(id);
    return found ? { ok: true } : { ok: false, error: "That tab is no longer open." };
  } catch (error) {
    return { ok: false, error: conciseError(error) };
  }
}

/** Open an empty tab in the session, as the host answers it. */
export async function openTabStep(
  session: BrowserPanePageSession
): Promise<{ ok: boolean; error?: string }> {
  try {
    await session.openTab();
    return { ok: true };
  } catch (error) {
    return { ok: false, error: `The tab could not open: ${conciseError(error)}` };
  }
}

/** An element of the active tab described by `read` (a pick), as the host answers it. */
export async function describePaneElement(
  session: BrowserPanePageSession,
  read: (session: BrowserPanePageSession) => Promise<PickedElement | null>,
  missing: string,
  shownUrl: () => string
): Promise<BrowserPanePickResult> {
  try {
    const picked = await session.untilBlocked(read(session));
    if (!picked.settled) return { ok: false, error: "The page is waiting on a dialog." };
    if (!picked.value) return { ok: false, error: missing };
    await session.refreshTitle();
    return { ok: true, element: picked.value, url: shownUrl(), title: session.title };
  } catch (error) {
    return { ok: false, error: `The element could not be read: ${conciseError(error)}` };
  }
}

/** The active tab's console or network log, as the host answers it. */
export interface PaneLogRead<T> {
  url: string;
  title: string;
  entries: T[];
}

export interface PaneScreenshot {
  mime: "image/png";
  base64: string;
  width: number;
  height: number;
  /** Viewport CSS-px area a zoomed capture covers (absent for the plain one). */
  region?: BrowserPaneRegion;
}

/**
 * The active tab as a CSS-px sized PNG (the coordinates the agent clicks with);
 * a `region` and / or `scale` takes the zoomed capture instead.
 */
export async function paneScreenshot(
  session: BrowserPanePageSession,
  viewport: BrowserPaneViewport,
  zoom: BrowserPaneZoomOptions = {}
): Promise<PaneScreenshot> {
  if (zoom.region || zoom.scale !== undefined)
    return zoomedScreenshot(session.page, viewport, zoom);
  const bytes = await withPaneDeadline("read", (timeout) =>
    session.page.screenshot({ type: "png", scale: "css", timeout })
  );
  const dims = pngDimensions(bytes) ?? viewport;
  return {
    mime: "image/png",
    base64: bytes.toString("base64"),
    width: dims.width,
    height: dims.height
  };
}

/**
 * `paneScreenshot` of the viewport the tab is shown at. A tab shown as a touch
 * device is captured from its own render, zoomed or not: Playwright's capture
 * would reset that render, so its path puts the override back afterwards.
 */
export async function screenshotActiveTab(
  session: BrowserPanePageSession,
  zoom: BrowserPaneZoomOptions = {}
): Promise<PaneScreenshot> {
  const zoomed = zoom.region !== undefined || zoom.scale !== undefined;
  const deviceCdp = session.deviceCdp;
  if (deviceCdp) {
    if (zoomed) {
      return zoomedScreenshot(session.page, session.viewport, zoom, (clip) =>
        captureRegionPng(deviceCdp, clip)
      );
    }
    const plain = await captureViewportPng(deviceCdp, session.viewport);
    return {
      mime: "image/png",
      base64: plain.bytes.toString("base64"),
      width: plain.width,
      height: plain.height
    };
  }
  try {
    return await paneScreenshot(session, session.viewport, zoom);
  } finally {
    await session.restoreEmulation();
  }
}

/** The tab's url, title and history read fresh, and the clients told. */
export async function refreshPaneSession(
  session: BrowserPanePageSession,
  notify: () => void
): Promise<void> {
  if (session.isClosed) return;
  session.url = session.page.url();
  await session.refreshTitle();
  await session.refreshHistory();
  notify();
}

/** The address the pane shows: a served local file as its `file://` URL, token values redacted. */
export function shownPaneUrl(
  localFiles: BrowserPaneLocalFiles,
  session: BrowserPanePageSession
): string {
  return redactBrowserPaneUrl(localFiles.displayUrl(session.url));
}

/** What the host answers an action with. */
export function paneResult(
  localFiles: BrowserPaneLocalFiles,
  session: BrowserPanePageSession | null,
  fields: { ok: boolean; detail?: string; error?: string; changes?: ActionChanges }
): BrowserPaneActionResult {
  return {
    ...fields.changes,
    ok: fields.ok,
    url: session ? shownPaneUrl(localFiles, session) : "",
    title: session?.title ?? "",
    ...(fields.detail ? { detail: fields.detail } : {}),
    ...(fields.error ? { error: fields.error } : {})
  };
}

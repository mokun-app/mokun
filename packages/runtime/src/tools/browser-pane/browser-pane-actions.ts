/**
 * Agent and user actions on the active pane page. Every action is bounded by
 * a short timeout; failures come back as `{ ok: false, error }`, never throws.
 */

import type { CDPSession, Locator, Page, Route } from "playwright";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import { pasteIntoPage } from "./browser-pane-clipboard.js";
import { clickWithModifiers, type BrowserPaneGestures } from "./browser-pane-gesture.js";
import { endPageComposition, setPageComposition } from "./browser-pane-page-cdp.js";
import { withPaneDeadline } from "./browser-pane-deadline.js";
import { explainActionFailure } from "./browser-pane-failure.js";
import { navigateToEnd, settleLoad, withSettledActivity } from "./browser-pane-settle.js";
import {
  describeBrowserPaneTarget,
  resolveBrowserPaneTarget,
  validateBrowserPaneTarget,
  type ResolvedTarget
} from "./browser-pane-targets.js";
import { conciseError } from "./browser-pane-text.js";
import { answerAction } from "./browser-pane-act-support.js";
import { announceIntent } from "./browser-pane-intent.js";
import { clickWithOptions } from "./browser-pane-pointer.js";
import {
  type BrowserPaneClickOptions,
  type BrowserPaneTarget,
  type BrowserPanePageInput,
  type BrowserPaneViewport
} from "./browser-pane-types.js";

export { paneDeadlineMs, withPaneDeadline, type PaneOperation } from "./browser-pane-deadline.js";
export {
  pageSnapshot,
  SNAPSHOT_MAX_CHARS,
  type PaneSnapshotOptions
} from "./browser-pane-snapshot.js";
export { settleLoad } from "./browser-pane-settle.js";
export { waitOnPage } from "./browser-pane-wait.js";
export {
  pageText,
  READ_TEXT_DEFAULT_CHARS,
  READ_TEXT_MAX_CHARS
} from "./browser-pane-page-text.js";
export { capText, conciseError } from "./browser-pane-text.js";

export interface PaneActionOutcome {
  ok: boolean;
  label?: string;
  detail?: string;
  error?: string;
}

/** goBack returns null for same-document history entries; compare urls instead. */
export async function urlChangedFrom(page: Page, beforeUrl: string): Promise<boolean> {
  await page.waitForTimeout(150).catch((error: unknown) => {
    noteSuppressedError("browser-pane-actions.urlChangedFrom", error, "probe");
    return undefined;
  });
  return page.url() !== beforeUrl;
}

/** Give a navigation a moment to reach `load` (slow pages continue in the background). */
export type PageHistoryDirection = "back" | "forward" | "reload";

export const PAGE_HISTORY_LABELS: Readonly<Record<PageHistoryDirection, string>> = {
  reload: "Reloaded the page",
  back: "Went back",
  forward: "Went forward"
};

/**
 * Bypass the HTTP cache for this page only while a reload runs, so an agent
 * reload cannot serve a pre-edit bundle: the tool's contract is "show current
 * truth" — a dev session kept rendering the old bundle from cached responses
 * while the server was already fresh, and page-level shortcuts (Cmd+Shift+R)
 * never reach browser chrome from the input lane. The switch lives on a
 * short-lived CDP session of the page's own target (other tabs and origins
 * keep their cache; Playwright's reload has no ignoreCache). Best-effort: a
 * failed CDP call degrades to a plain reload instead of failing the action.
 * The returned function restores the cache and releases the session.
 */
async function bypassCacheForPage(page: Page): Promise<() => Promise<void>> {
  let session: CDPSession | undefined;
  try {
    session = await page.context().newCDPSession(page);
    await session.send("Network.enable");
    await session.send("Network.setCacheDisabled", { cacheDisabled: true });
  } catch (error) {
    noteSuppressedError("browser-pane-actions.reload-bypass-cache", error, "probe");
  }
  return async () => {
    if (!session) return;
    try {
      await session.send("Network.setCacheDisabled", { cacheDisabled: false });
    } catch (error) {
      noteSuppressedError("browser-pane-actions.reload-restore-cache", error, "probe");
    }
    await session
      .detach()
      .catch((error: unknown) =>
        noteSuppressedError("browser-pane-actions.reload-detach", error, "best-effort")
      );
  };
}

/**
 * Holds back every navigation that would send a form again while a history step
 * runs. Automation answers the browser's "send the form again?" question with
 * yes, so a back or reload would repeat an order, a payment or a message.
 */
async function holdResubmits(
  page: Page
): Promise<{ held: () => boolean; release: () => Promise<void> }> {
  let held = false;
  const hold = (route: Route) => {
    const request = route.request();
    if (!request.isNavigationRequest() || request.method() === "GET") return route.fallback();
    held = true;
    return route.abort("aborted");
  };
  await page.route("**/*", hold);
  return { held: () => held, release: () => page.unroute("**/*", hold) };
}

/**
 * Back / forward / reload on `page`; "none" when its history has no such step,
 * "resubmit" when `holdResubmits` kept it from sending a form again.
 * `bypassCache` (agent reloads) keeps the HTTP cache off until the load settled.
 */
export async function stepPageHistory(
  page: Page,
  direction: PageHistoryDirection,
  timeoutMs: number,
  options: { bypassCache?: boolean; holdResubmits?: boolean } = {}
): Promise<"moved" | "none" | "resubmit"> {
  const navigation = { waitUntil: "domcontentloaded" as const, timeout: timeoutMs };
  const beforeUrl = page.url();
  const restoreCache =
    direction === "reload" && options.bypassCache ? await bypassCacheForPage(page) : undefined;
  const resubmits = options.holdResubmits ? await holdResubmits(page) : undefined;
  try {
    if (direction === "reload") {
      await navigateToEnd(page, () => page.reload(navigation));
    } else {
      const moved = await navigateToEnd(page, () =>
        direction === "back" ? page.goBack(navigation) : page.goForward(navigation)
      );
      if (moved === null && !resubmits?.held() && !(await urlChangedFrom(page, beforeUrl))) {
        return "none";
      }
    }
    if (resubmits?.held()) return "resubmit";
    await settleLoad(page);
    return "moved";
  } catch (error) {
    // The held navigation fails the step itself.
    if (resubmits?.held()) return "resubmit";
    throw error;
  } finally {
    await resubmits?.release();
    await restoreCache?.();
  }
}

export async function clickTarget(
  page: Page,
  input: BrowserPaneTarget,
  viewport: BrowserPaneViewport,
  options?: BrowserPaneClickOptions
): Promise<PaneActionOutcome> {
  if (options) return clickWithOptions(page, input, options, viewport);
  const validated = validateBrowserPaneTarget(input, viewport);
  if (!validated.ok) return { ok: false, error: validated.error };
  const label = `Clicked ${describeBrowserPaneTarget(validated.target)}`;
  const resolved = await resolveBrowserPaneTarget(page, validated);
  if (resolved.kind === "missing") return { ok: false, error: resolved.error };
  await announceIntent("click", resolved, viewport);
  try {
    await withSettledActivity(page, () =>
      resolved.kind === "point"
        ? page.mouse.click(resolved.x, resolved.y)
        : withPaneDeadline("action", (timeout) => resolved.locator.click({ timeout }))
    );
  } catch (error) {
    return { ok: false, error: explainActionFailure("Click failed", error, conciseError(error)) };
  }
  return answerAction(page, label, locatorOf(resolved), detailOf(resolved));
}

function locatorOf(resolved: ResolvedTarget | undefined): Locator | undefined {
  return resolved?.kind === "locator" ? resolved.locator : undefined;
}

function detailOf(resolved: ResolvedTarget | undefined): string | undefined {
  return resolved?.kind === "locator" ? resolved.detail : undefined;
}

export async function typeIntoTarget(
  page: Page,
  input: BrowserPaneTarget | undefined,
  text: string,
  options: { submit?: boolean; clear?: boolean },
  viewport: BrowserPaneViewport
): Promise<PaneActionOutcome> {
  let label = "Typed text";
  let resolved: ResolvedTarget | undefined;
  if (input) {
    const validated = validateBrowserPaneTarget(input, viewport);
    if (!validated.ok) return { ok: false, error: validated.error };
    label = `Typed into ${describeBrowserPaneTarget(validated.target)}`;
    resolved = await resolveBrowserPaneTarget(page, validated);
    if (resolved.kind === "missing") return { ok: false, error: resolved.error };
    await announceIntent("type", resolved, viewport);
  }
  try {
    await withSettledActivity(page, async () => {
      if (resolved?.kind === "locator") {
        await typeIntoLocator(resolved.locator, text, options.clear !== false);
      } else {
        if (resolved?.kind === "point") await page.mouse.click(resolved.x, resolved.y);
        await typeText(page, text);
      }
      if (options.submit) await page.keyboard.press("Enter");
    });
  } catch (error) {
    return { ok: false, error: explainActionFailure("Typing failed", error, conciseError(error)) };
  }
  return answerAction(
    page,
    options.submit ? `${label} and submitted` : label,
    locatorOf(resolved),
    detailOf(resolved)
  );
}

/**
 * Longest text sent key by key; longer text goes in as one insertion, because a
 * key press is a round trip each.
 * @provenance design
 */
const TYPE_KEYSTROKE_MAX_CHARS = 200;

interface FillCandidate {
  isContentEditable: boolean;
  localName: string;
  type?: string;
}

/** Runs in the page: whether Playwright's `fill` accepts the element (a text-like input, a textarea, an editable region). */
function acceptsFill(element: FillCandidate): boolean {
  if (element.isContentEditable || element.localName === "textarea") return true;
  const fillable = [
    "text",
    "search",
    "url",
    "tel",
    "email",
    "password",
    "number",
    "date",
    "datetime-local",
    "month",
    "time",
    "week"
  ];
  return element.localName === "input" && fillable.includes(element.type ?? "");
}

export async function typeText(page: Page, text: string): Promise<void> {
  if (text.length > TYPE_KEYSTROKE_MAX_CHARS) await page.keyboard.insertText(text);
  else await page.keyboard.type(text);
}

async function typeIntoLocator(locator: Locator, text: string, clear: boolean): Promise<void> {
  const fillable =
    clear &&
    (await withPaneDeadline("action", (timeout) =>
      locator.evaluate(acceptsFill as (element: never) => boolean, undefined, { timeout })
    )) === true;
  if (fillable) {
    // A fill that times out is the element not becoming editable: retyping would hit whatever has focus.
    await withPaneDeadline("action", (timeout) => locator.fill(text, { timeout }));
    return;
  }
  await withPaneDeadline("action", (timeout) => locator.click({ timeout }));
  await typeText(locator.page(), text);
}

export async function pressKey(page: Page, key: string): Promise<PaneActionOutcome> {
  const trimmed = key.trim();
  if (!trimmed) return { ok: false, error: "A key is required (e.g. Enter, Tab, Escape, Meta+a)." };
  try {
    await withSettledActivity(page, () => page.keyboard.press(trimmed));
  } catch (error) {
    return { ok: false, error: `Key press failed: ${conciseError(error)}` };
  }
  return answerAction(page, `Pressed ${trimmed}`, undefined);
}

export async function scrollPage(
  page: Page,
  options: { deltaY?: number; target?: BrowserPaneTarget },
  viewport: BrowserPaneViewport
): Promise<PaneActionOutcome> {
  try {
    if (options.target) {
      const validated = validateBrowserPaneTarget(options.target, viewport);
      if (!validated.ok) return { ok: false, error: validated.error };
      const resolved = await resolveBrowserPaneTarget(page, validated);
      if (resolved.kind === "missing") return { ok: false, error: resolved.error };
      await announceIntent("scroll", resolved, viewport);
      if (resolved.kind === "locator") {
        await withPaneDeadline("action", (timeout) =>
          resolved.locator.scrollIntoViewIfNeeded({ timeout })
        );
        return { ok: true, label: `Scrolled to ${describeBrowserPaneTarget(validated.target)}` };
      }
      await page.mouse.move(resolved.x, resolved.y);
    } else {
      const center = { kind: "point" as const, x: viewport.width / 2, y: viewport.height / 2 };
      await announceIntent("scroll", center, viewport);
      await page.mouse.move(center.x, center.y);
    }
    const deltaY = options.deltaY ?? Math.round(viewport.height * 0.8);
    await withSettledActivity(page, () => page.mouse.wheel(0, deltaY));
    return { ok: true, label: deltaY >= 0 ? "Scrolled down" : "Scrolled up" };
  } catch (error) {
    return { ok: false, error: explainActionFailure("Scroll failed", error, conciseError(error)) };
  }
}

/** Playwright key chord from a key plus modifier names ("Meta", "Shift"). */
export function keyChord(key: string, modifiers: readonly string[] | undefined): string {
  const mods = (modifiers ?? [])
    .map((mod) => mod.trim())
    .filter(Boolean)
    .map((mod) => mod[0]!.toUpperCase() + mod.slice(1));
  return [...new Set(mods), key].join("+");
}

/** Where the user's pointer is on a page, as far as pane input moved it. */
export interface PanePointer {
  x: number;
  y: number;
}

/**
 * Forward one pane input event; user input never waits for page settle. A
 * wheel at the pointer's current spot skips the move (each one is a renderer
 * round trip). Returns where the pointer is afterwards.
 */
export async function dispatchUserInput(
  page: Page,
  event: BrowserPanePageInput,
  pointer: PanePointer | null,
  gestures: BrowserPaneGestures
): Promise<PanePointer | null> {
  switch (event.kind) {
    case "click":
      if (event.modifiers?.length) await clickWithModifiers(page, event);
      else
        await page.mouse.click(event.x, event.y, {
          button: event.button ?? "left",
          clickCount: Math.max(1, Math.min(3, event.clickCount ?? 1))
        });
      return { x: event.x, y: event.y };
    case "down":
      await gestures.down(page, event);
      return { x: event.x, y: event.y };
    case "up":
      await gestures.up(page, event);
      return { x: event.x, y: event.y };
    case "move":
      await page.mouse.move(event.x, event.y);
      gestures.noteMoved(event.x, event.y);
      return { x: event.x, y: event.y };
    case "wheel":
      if (pointer?.x !== event.x || pointer.y !== event.y) await page.mouse.move(event.x, event.y);
      await page.mouse.wheel(event.deltaX, event.deltaY);
      return { x: event.x, y: event.y };
    case "key":
      await page.keyboard.press(keyChord(event.key, event.modifiers));
      return pointer;
    case "text":
      await typeText(page, event.text);
      return pointer;
    case "composition":
      await setPageComposition(page, event);
      return pointer;
    case "compositionEnd":
      await endPageComposition(page, event.text);
      return pointer;
    case "paste":
      if (typeof event.text === "string") await pasteIntoPage(page, event.text);
      return pointer;
  }
}

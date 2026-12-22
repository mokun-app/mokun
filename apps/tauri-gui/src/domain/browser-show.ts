/**
 * "Show in the pane" of a browser step card: which tab the pane selects.
 * The tab the call opened wins when it is still open; else the open tab on the
 * same page (origin and path); else the pane is only revealed.
 */

import type { BrowserShowTarget } from "./presentation-browser-step.js";
import type { BrowserPaneTabView } from "./browser-pane.js";
import { trimTrailing } from "./char-trim.js";

function pageKey(url: string): string | null {
  try {
    const parsed = new URL(url);
    return `${parsed.origin}${trimTrailing(parsed.pathname, "/")}`;
  } catch {
    return null;
  }
}

/** The tab to select, or null when no open tab fits. */
export function browserShowTab(
  tabs: readonly BrowserPaneTabView[],
  show: BrowserShowTarget
): string | null {
  if (show.tabId && tabs.some((tab) => tab.id === show.tabId)) return show.tabId;
  const wanted = pageKey(show.url);
  if (wanted === null) return null;
  return tabs.find((tab) => pageKey(tab.url) === wanted)?.id ?? null;
}

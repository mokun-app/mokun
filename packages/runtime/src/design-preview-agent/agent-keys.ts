/** Key reading of the design preview agent: which chords the host takes (history, mode letters) and where a key was meant for the page itself. */

import {
  zoomKeyOf,
  type DesignPreviewAgentMessage,
  type DesignPreviewHistoryDirection,
  type DesignPreviewMode
} from "./protocol.js";

/**
 * ⌘Z / ⇧⌘Z (Ctrl+Z / Ctrl+Shift+Z elsewhere; Ctrl+Y too on Windows) → the history step the host takes.
 * `platform` is `navigator.platform`: the chord's modifier is the one the host's menu uses there.
 */
export function historyKeyOf(
  event: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean; shiftKey: boolean },
  platform: string
): DesignPreviewHistoryDirection | null {
  if (event.altKey) return null;
  const mac = /^Mac/i.test(platform);
  if (mac ? !event.metaKey || event.ctrlKey : !event.ctrlKey || event.metaKey) return null;
  const key = event.key.toLowerCase();
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  return key === "y" && !event.shiftKey && /^Win/i.test(platform) ? "redo" : null;
}

/** The event went to an element matching `selector` that is not switched off for editing. */
export function reachedEditable(event: Event, selector: string): boolean {
  const target = event.composedPath()[0];
  if (!(target instanceof Element)) return false;
  const editable = target.closest(selector);
  return (
    editable !== null &&
    (!(editable instanceof HTMLElement) || editable.contentEditable !== "false")
  );
}

export const EDITABLE = "input, textarea, select, [contenteditable]";

/** An Esc the page handled or means for itself: already handled, typed into an editable control, or inside an open dialog. */
export function escapeBelongsToPage(event: KeyboardEvent): boolean {
  if (event.defaultPrevented) return true;
  if (reachedEditable(event, EDITABLE)) return true;
  const target = event.composedPath()[0];
  return (
    target instanceof Element &&
    target.closest('dialog[open], [role="dialog"], [role="alertdialog"]') !== null
  );
}

/** The history step a key asks for, unless someone is typing: a text field or the in-place text edit keeps its own undo. */
function historyKeyWhenIdle(
  event: KeyboardEvent,
  platform: string,
  textActive: boolean
): DesignPreviewHistoryDirection | null {
  if (event.isComposing || textActive) return null;
  const step = historyKeyOf(event, platform);
  return step && !reachedEditable(event, `${EDITABLE}, [role="textbox"]`) ? step : null;
}

/** The bare letter a mode key (the host's table) is typed as: only while a mode is on and nobody types. */
export function pageKeyOf(
  event: KeyboardEvent,
  mode: DesignPreviewMode,
  textActive: boolean
): string | null {
  if (mode === "none" || textActive || event.isComposing || event.repeat) return null;
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return null;
  if (event.key.length !== 1 || !/^\p{L}$/u.test(event.key)) return null;
  return reachedEditable(event, EDITABLE) ? null : event.key.toLowerCase();
}

/** The zoom or history chord the host takes from the page, as its message; null for any other key. */
export function hostChordOf(
  event: KeyboardEvent,
  platform: string,
  typing: boolean
): DesignPreviewAgentMessage | null {
  const zoom = zoomKeyOf(event);
  if (zoom) return { type: "zoomKey", key: zoom };
  const direction = historyKeyWhenIdle(event, platform, typing);
  return direction ? { type: "historyKey", direction } : null;
}

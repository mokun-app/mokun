/**
 * ⌘Z / ⇧⌘Z (Ctrl on Windows and Linux; Windows also Ctrl+Y) over the shown
 * design page. The chord belongs to the page only where the keys are not
 * someone's text: a text field, an editable element (the composer, the editor,
 * the comment card) keeps its own undo, and so does the page's in-place text
 * edit (it types inside the frame, whose keys never reach this window).
 */

import { useEffect } from "react";
import { APP_SHORTCUTS, matchesShortcut } from "../application/app-menu-model.js";
import type { DesktopPlatform } from "../domain/capabilities.js";
import type { DesignHistoryDirection, DesignPageHistory } from "./use-design-page-history.js";

type ChordEvent = Pick<
  KeyboardEvent,
  "key" | "code" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey"
>;

/** Which step a key chord asks for; null: not a history chord. */
export function historyChord(
  event: ChordEvent,
  platform: DesktopPlatform
): DesignHistoryDirection | null {
  if (matchesShortcut(event, APP_SHORTCUTS.undo)) return "undo";
  if (matchesShortcut(event, APP_SHORTCUTS.redo)) return "redo";
  const windowsRedo =
    platform === "windows" &&
    event.ctrlKey &&
    !event.metaKey &&
    !event.shiftKey &&
    !event.altKey &&
    event.key.toLowerCase() === "y";
  return windowsRedo ? "redo" : null;
}

/** The element a key goes to takes text itself (so the chord is its undo, not the page's). */
export function takesText(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return (
    target.closest("input, textarea, select, [contenteditable='true'], [role='textbox']") !== null
  );
}

/** Takes the step when its change is reachable now (not paused, something to give); false: nothing ran. */
export function stepHistory(
  history: Pick<DesignPageHistory, "undo" | "redo" | "run"> & {
    draftsPending?: boolean | undefined;
  },
  direction: DesignHistoryDirection
): boolean {
  const reachable = direction === "undo" ? history.undo || history.draftsPending : history.redo;
  if (!reachable) return false;
  history.run(direction);
  return true;
}

/** Registers the chord while `active`; a step that is not reachable leaves the key alone. */
export function useDesignHistoryShortcut(
  history: Pick<DesignPageHistory, "undo" | "redo" | "run"> & {
    draftsPending?: boolean | undefined;
  },
  platform: DesktopPlatform,
  active: boolean
): void {
  const { undo, redo, run, draftsPending } = history;
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing || takesText(event.target)) return;
      const direction = historyChord(event, platform);
      if (direction && stepHistory({ undo, redo, run, draftsPending }, direction)) {
        event.preventDefault();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, platform, undo, redo, run, draftsPending]);
}

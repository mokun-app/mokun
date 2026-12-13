/**
 * V, C and B pick the open design's mode (Edit, Comment, Operate) while its page is shown. They are
 * bare keys, so they belong to the page only where no key is someone's text: a field, an editable
 * element or a held modifier leaves them alone (the page's own keys reach its frame, never this
 * window).
 */

import { useEffect } from "react";
import { APP_SHORTCUTS, matchesShortcut } from "../application/app-menu-model.js";
import { takesText } from "./use-design-history-shortcut.js";
import type { DesignMode } from "./use-design-select.js";

type ChordEvent = Pick<
  KeyboardEvent,
  "key" | "code" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey"
>;

const MODE_KEYS = [
  [APP_SHORTCUTS.designModeEdit, "edit"],
  [APP_SHORTCUTS.designModeComment, "comment"],
  [APP_SHORTCUTS.designModeOperate, "operate"]
] as const satisfies ReadonlyArray<readonly [unknown, DesignMode]>;

/** The mode a key chord asks for; null: not a mode key. */
export function modeChord(event: ChordEvent): DesignMode | null {
  return MODE_KEYS.find(([spec]) => matchesShortcut(event, spec))?.[1] ?? null;
}

/**
 * The mode a bare letter asks for, as the page agent forwards it (`pageKey`: a letter typed while the
 * page frame has focus, which this window never sees); the same table as the window's keys.
 */
export function modeForLetter(letter: string): DesignMode | null {
  return modeChord({
    key: letter,
    code: `Key${letter.toUpperCase()}`,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    altKey: false
  });
}

/** A letter the page agent forwarded: the mode it names, if any, is set. */
export function applyModeLetter(setMode: (mode: DesignMode) => void, letter: string): void {
  const mode = modeForLetter(letter);
  if (mode) setMode(mode);
}

/** Registers the keys while `active`. */
export function useDesignModeShortcut(setMode: (mode: DesignMode) => void, active: boolean): void {
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.isComposing || event.repeat || takesText(event.target)) {
        return;
      }
      const mode = modeChord(event);
      if (!mode) return;
      event.preventDefault();
      setMode(mode);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [active, setMode]);
}

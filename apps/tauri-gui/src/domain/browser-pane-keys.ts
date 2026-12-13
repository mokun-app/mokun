/**
 * Keyboard side of the browser pane: DOM key events mapped to runtime inputs
 * (`browserKeyInput`), the pane's own shortcuts (`browserShortcut`) and the
 * zoom steps they walk. Pure, so every platform quirk has a test.
 */

import type { BrowserPaneUserInput } from "./browser-pane.js";

const NAMED_KEYS: ReadonlySet<string> = new Set([
  "Enter",
  "Backspace",
  "Tab",
  "Escape",
  "ArrowUp",
  "ArrowDown",
  "ArrowLeft",
  "ArrowRight",
  "Delete",
  "Home",
  "End",
  "PageUp",
  "PageDown"
]);

export interface KeyLike {
  key: string;
  metaKey: boolean;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  /** Windows reports AltGr as Ctrl+Alt; this tells the two apart where the platform offers it. */
  getModifierState?: (key: "AltGraph") => boolean;
}

export type BrowserClipboardChord = "copy" | "cut" | "paste";

/** Cmd/Ctrl + C, X or V alone: the shortcuts the pane serves from the system clipboard. */
export function browserClipboardChord(event: KeyLike): BrowserClipboardChord | null {
  if (event.altKey || event.shiftKey || event.metaKey === event.ctrlKey) return null;
  switch (event.key.toLowerCase()) {
    case "c":
      return "copy";
    case "x":
      return "cut";
    case "v":
      return "paste";
    default:
      return null;
  }
}

/** A printable key typed with AltGr (or Ctrl+Alt, how Windows reports it) is text, not a chord. */
function isAltGraphText(event: KeyLike, printable: boolean): boolean {
  if (!printable || event.metaKey) return false;
  return event.getModifierState?.("AltGraph") === true || (event.ctrlKey && event.altKey);
}

/**
 * A DOM key event → the runtime input: printable text as `text`, named keys
 * and Cmd/Ctrl/Alt combos as Playwright key names ("Enter", "Meta+a",
 * "Shift+ArrowLeft"). Copy and cut chords become their own input; the paste
 * chord is no input here — it is left to the webview, whose `paste` event
 * carries the clipboard text. Null for bare modifiers, dead keys (they arrive
 * as composition) and unmapped keys.
 */
export function browserKeyInput(event: KeyLike): BrowserPaneUserInput | null {
  const { key } = event;
  const printable = key.length === 1;
  if (isAltGraphText(event, printable)) return { kind: "text", text: key };
  const clipboard = browserClipboardChord(event);
  if (clipboard === "paste") return null;
  if (clipboard) return { kind: clipboard };
  const chord = event.metaKey || event.ctrlKey;
  if (printable && !chord) return { kind: "text", text: key };
  if (!printable && !NAMED_KEYS.has(key)) return null;
  const modifiers = [
    event.metaKey ? "Meta" : null,
    event.ctrlKey ? "Control" : null,
    event.altKey ? "Alt" : null,
    event.shiftKey ? "Shift" : null
  ].filter((part): part is string => part !== null);
  return { kind: "key", key: [...modifiers, printable ? key.toLowerCase() : key].join("+") };
}

export type BrowserShortcut =
  | "address"
  | "reload"
  | "back"
  | "forward"
  | "find"
  | "zoomIn"
  | "zoomOut"
  | "zoomReset"
  | "devtools"
  | "leavePage";

/** Cmd/Ctrl + Alt + I: the DevTools drawer (the physical key, since Alt rewrites the character on a Mac). */
export function isDevtoolsChord(event: KeyLike & { code?: string }): boolean {
  const mod = event.ctrlKey || event.metaKey;
  return (
    mod &&
    event.altKey &&
    !event.shiftKey &&
    (event.code === "KeyI" || event.key.toLowerCase() === "i")
  );
}

/**
 * The shortcuts the pane keeps for itself while the page has focus (the usual
 * browser ones); everything else goes to the page. Ctrl+F6 and Shift+Esc are
 * the way out of the page for keyboard users, since Tab belongs to the page.
 */
export function browserShortcut(event: KeyLike & { code?: string }): BrowserShortcut | null {
  const { key } = event;
  const mod = event.ctrlKey || event.metaKey;
  if (key === "F6" && event.ctrlKey && !event.altKey) return "leavePage";
  if (key === "Escape" && event.shiftKey && !mod && !event.altKey) return "leavePage";
  if (key === "F5" && !event.altKey) return "reload";
  if (isDevtoolsChord(event)) return "devtools";
  if (event.altKey && !mod && !event.shiftKey) {
    if (key === "ArrowLeft") return "back";
    if (key === "ArrowRight") return "forward";
    return null;
  }
  if (!mod || event.altKey) return null;
  if (event.metaKey && !event.shiftKey && !event.ctrlKey) {
    if (key === "[") return "back";
    if (key === "]") return "forward";
  }
  switch (key.toLowerCase()) {
    case "l":
      return event.shiftKey ? null : "address";
    case "r":
      return event.shiftKey ? null : "reload";
    case "f":
      return event.shiftKey ? null : "find";
    case "+":
    case "=":
      return "zoomIn";
    case "-":
    case "_":
      return "zoomOut";
    case "0":
      return "zoomReset";
    default:
      return null;
  }
}

/** The zoom factors a step walks, Chromium's own ladder. */
export const BROWSER_ZOOM_LEVELS: readonly number[] = [
  0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3
];

/** The next level up or down from `current` (1 = 100 %), clamped to the ladder. */
export function zoomStep(current: number, direction: 1 | -1): number {
  const levels = BROWSER_ZOOM_LEVELS;
  if (direction > 0) return levels.find((level) => level > current + 0.001) ?? levels.at(-1) ?? 1;
  return [...levels].reverse().find((level) => level < current - 0.001) ?? levels[0] ?? 1;
}

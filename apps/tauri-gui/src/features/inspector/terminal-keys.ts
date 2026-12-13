/**
 * The terminal's clipboard keys per platform. Windows follows Windows Terminal: Ctrl+C copies a
 * selection (else it is ^C for the shell), Ctrl+Shift+C / Ctrl+Insert copy, Ctrl+V /
 * Ctrl+Shift+V / Shift+Insert paste, a right click copies a selection or pastes. macOS uses
 * Cmd+C / Cmd+V; Linux Ctrl+Shift+C / Ctrl+Shift+V (Ctrl+C stays ^C). A pure function so the
 * mapping is testable without a terminal.
 */

import type { DesktopPlatform } from "../../domain/capabilities.js";
import {
  APP_SHORTCUTS,
  OFF_MAC_ALIAS_HOTKEYS,
  matchesShortcut,
  platformShortcut
} from "../../application/app-menu-model.js";

export type TerminalClipboardAction = "copy" | "paste";

export interface TerminalKey {
  key: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

/** The clipboard action a key press stands for, or null when the shell gets it. */
export function terminalClipboardKey(
  event: TerminalKey,
  platform: DesktopPlatform,
  hasSelection: boolean
): TerminalClipboardAction | null {
  if (event.altKey) return null;
  const key = event.key.toLowerCase();
  if (platform === "macos") {
    if (!event.metaKey || event.ctrlKey || event.shiftKey) return null;
    if (key === "c") return hasSelection ? "copy" : null;
    return key === "v" ? "paste" : null;
  }
  if (event.metaKey) return null;
  if (event.shiftKey && !event.ctrlKey) return key === "insert" ? "paste" : null;
  if (!event.ctrlKey) return null;
  if (key === "insert" && !event.shiftKey) return hasSelection ? "copy" : null;
  if (key === "c") {
    if (event.shiftKey) return hasSelection ? "copy" : null;
    return platform === "windows" && hasSelection ? "copy" : null;
  }
  if (key === "v") return platform === "windows" || event.shiftKey ? "paste" : null;
  return null;
}

/** A right click copies the selection, else pastes: Windows Terminal's behaviour. */
export function terminalRightClick(hasSelection: boolean): TerminalClipboardAction {
  return hasSelection ? "copy" : "paste";
}

/**
 * Chords that skip the shell and reach the app while the terminal has focus: only the ones that
 * toggle the terminal itself, so the panel can be closed from inside it (VS Code's
 * commandsToSkipShell). Every other Ctrl chord stays the shell's (Ctrl+K, Ctrl+N, Ctrl+B …).
 */
export function terminalSkipsShell(
  event: TerminalKey & { code?: string },
  platform: DesktopPlatform
): boolean {
  const toggles = [
    APP_SHORTCUTS.toggleTerminal,
    ...(platform === "macos"
      ? []
      : OFF_MAC_ALIAS_HOTKEYS.filter(([, command]) => command === "toggle-terminal").map(
          ([spec]) => spec
        ))
  ];
  return toggles.some((spec) =>
    matchesShortcut({ code: "", ...event }, platformShortcut(spec, platform))
  );
}

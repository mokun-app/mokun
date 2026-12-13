/**
 * Bottom terminal drawer height policy — Swift `BottomTerminalPanel`
 * (`@AppStorage("terminalPanelHeight")`, default 240, floor 120) capped by
 * `MainShellLayout.terminalMaximumHeight` (30 % of the chat column, ≤ 600)
 * so a restored height always leaves room for transcript and composer.
 */

export const TERMINAL_MIN_HEIGHT = 120;
export const TERMINAL_DEFAULT_HEIGHT = 240;
export const TERMINAL_HEIGHT_STORAGE_KEY = "mokun.terminalPanelHeight";

/** Swift `MainShellLayout.terminalMaximumHeight(availableHeight:)`. */
export function terminalMaximumHeight(availableHeight: number): number {
  return Math.min(600, Math.max(0, availableHeight * 0.3));
}

/** Swift `panelHeight`: `min(maximum, max(120, height))`. */
export function clampTerminalHeight(height: number, maximum: number): number {
  return Math.min(maximum, Math.max(TERMINAL_MIN_HEIGHT, height));
}

/**
 * Swift drag: the proposal starts from the stored height (already capped by
 * the current maximum) and grows as the pointer moves up.
 */
export function dragTerminalHeight(stored: number, deltaY: number, maximum: number): number {
  return clampTerminalHeight(Math.min(maximum, stored) - deltaY, maximum);
}

export function readStoredTerminalHeight(): number {
  try {
    const raw = globalThis.localStorage?.getItem(TERMINAL_HEIGHT_STORAGE_KEY);
    const parsed = raw ? Number(raw) : Number.NaN;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : TERMINAL_DEFAULT_HEIGHT;
  } catch {
    return TERMINAL_DEFAULT_HEIGHT;
  }
}

export function writeStoredTerminalHeight(height: number): void {
  try {
    globalThis.localStorage?.setItem(TERMINAL_HEIGHT_STORAGE_KEY, String(Math.round(height)));
  } catch {
    // Storage unavailable (private mode / quota): the height stays session-only.
  }
}

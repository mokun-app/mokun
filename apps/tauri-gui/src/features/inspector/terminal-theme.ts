/**
 * xterm.js colors from the design tokens: the 16 ANSI slots map onto the
 * palette's status colors and tints, so a terminal follows the theme and the
 * contrast-adjusted tokens instead of carrying a palette of its own.
 */

import type { ITheme } from "@xterm/xterm";
import { paletteFor, tintColor, withAlpha, type ThemeMode } from "../../ui/theme/tokens.js";

export function xtermTheme(mode: ThemeMode): ITheme {
  const palette = paletteFor(mode);
  const dark = mode === "dark";
  return {
    background: palette.sidebarBackground,
    foreground: palette.ink,
    cursor: palette.accent,
    cursorAccent: palette.sidebarBackground,
    selectionBackground: withAlpha(palette.accent, 0.3),
    black: dark ? palette.chromeRaised : palette.ink,
    red: tintColor(mode, "red"),
    green: tintColor(mode, "green"),
    yellow: palette.warning,
    blue: tintColor(mode, "blue"),
    magenta: tintColor(mode, "purple"),
    cyan: tintColor(mode, "teal"),
    white: palette.inkSecondary,
    brightBlack: palette.inkMuted,
    brightRed: palette.danger,
    brightGreen: palette.success,
    brightYellow: dark ? palette.warning : tintColor(mode, "orange"),
    brightBlue: tintColor(mode, "indigo"),
    brightMagenta: tintColor(mode, "pink"),
    brightCyan: tintColor(mode, "teal"),
    brightWhite: palette.ink
  };
}

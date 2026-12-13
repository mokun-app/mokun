/**
 * The titlebar's two segmented rails (the Chat / Code / Design switch and the
 * Chat ↔ companion switch): one look, so they cannot drift apart. The rail is
 * ink at the `hoverFill` strength with no stroke; the selected segment is a
 * solid panel-background chip at `raised` elevation.
 */

import type { CSSProperties } from "react";
import {
  elevation,
  opacity,
  paletteFor,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";

export function modeRailStyle(mode: ThemeMode): CSSProperties {
  return { background: withAlpha(paletteFor(mode).ink, opacity.hoverFill) };
}

export function modeRailSegmentStyle(mode: ThemeMode, active: boolean): CSSProperties {
  const palette = paletteFor(mode);
  return {
    color: active ? palette.ink : palette.inkSecondary,
    background: active ? palette.panelBackground : "transparent",
    boxShadow: active ? elevation("raised") : "none"
  };
}

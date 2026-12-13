/**
 * The look of a field in a pane header's row: the browser pane's address field and the Design
 * preview bar's page field are drawn from this one style (height, radius, border, fill).
 */

import type { CSSProperties } from "react";
import { paletteFor, radii, withAlpha, type ThemeMode } from "./tokens.js";

export function chromeFieldStyle(mode: ThemeMode): CSSProperties {
  const palette = paletteFor(mode);
  return {
    boxSizing: "border-box",
    height: 28,
    padding: "0 10px",
    borderRadius: radii.textField,
    border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`,
    background: withAlpha(palette.panelMuted, 0.9),
    color: palette.ink
  };
}

/**
 * One keycap: a small bordered cap that names a key or chord ("↵", "⌘K").
 * `decorative` hides it from assistive technology where the control it sits
 * beside already carries the shortcut (`aria-keyshortcuts`, a label).
 */

import type { JSX } from "react";
import {
  fontStacks,
  paletteFor,
  radii,
  sizeStyle,
  withAlpha,
  type ThemeMode
} from "../theme/tokens.js";

export interface KeycapProps {
  mode: ThemeMode;
  children: string;
  decorative?: boolean;
  /** Fainter ink, for a hint that is not the row's own action. */
  faint?: boolean;
}

export function Keycap({
  mode,
  children,
  decorative = false,
  faint = false
}: KeycapProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <kbd
      {...(decorative ? { "aria-hidden": true } : {})}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        minWidth: 18,
        boxSizing: "border-box",
        fontFamily: fontStacks.mono,
        ...sizeStyle("monoCaption"),
        padding: "1px 6px",
        borderRadius: radii.badge,
        color: faint ? palette.inkMuted : palette.inkSecondary,
        background: withAlpha(palette.panelMuted, 0.9),
        border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`
      }}
    >
      {children}
    </kbd>
  );
}

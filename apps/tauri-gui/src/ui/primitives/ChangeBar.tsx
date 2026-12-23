/**
 * The bar that sticks to the bottom of a page while it holds changes that are
 * not saved: what they are, and what to do. Swift twin: `MokunChangeBar.swift`.
 */

import type { JSX, ReactNode } from "react";
import { elevation, paletteFor, radii, sizeStyle, type ThemeMode } from "../theme/tokens.js";

export function ChangeBar({
  mode,
  text,
  children
}: {
  mode: ThemeMode;
  text: string;
  /** The buttons. */
  children: ReactNode;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      role="status"
      style={{
        position: "sticky",
        bottom: 16,
        display: "flex",
        alignItems: "center",
        gap: 12,
        padding: "8px 8px 8px 16px",
        borderRadius: radii.card,
        background: palette.chromeRaised,
        boxShadow: `${elevation("float")}, inset 0 0 0 1px ${palette.borderSoft}`,
        ...sizeStyle("bodySmall"),
        color: palette.ink
      }}
    >
      <span style={{ flex: 1, minWidth: 0 }}>{text}</span>
      {children}
    </div>
  );
}

/**
 * The eyebrow: the small uppercase caption above a group of rows — Swift
 * `mokunSectionLabel()` (`App/MokunControls.swift`). The one owner of uppercase
 * and letter spacing; `style` is layout only (display, margin, padding).
 */

import type { CSSProperties, JSX, ReactNode } from "react";
import { fontStacks, paletteFor, type ThemeMode, roleStyle } from "../theme/tokens.js";

export interface EyebrowProps {
  mode: ThemeMode;
  as?: "span" | "div" | "h2" | "h3";
  italic?: boolean;
  /** Layout only. */
  style?: CSSProperties;
  children: ReactNode;
}

export function Eyebrow({
  mode,
  as: Tag = "span",
  italic = false,
  style,
  children
}: EyebrowProps): JSX.Element {
  return (
    <Tag
      style={{
        margin: 0,
        fontFamily: fontStacks.chrome,
        ...roleStyle("sectionLabel"),
        fontStyle: italic ? "italic" : undefined,
        textTransform: "uppercase",
        color: paletteFor(mode).inkMuted,
        ...style
      }}
    >
      {children}
    </Tag>
  );
}

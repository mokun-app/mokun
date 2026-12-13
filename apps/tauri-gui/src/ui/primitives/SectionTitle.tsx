/**
 * The title of a page section: sentence case, `typeScale.sectionTitle`
 * semibold, ink — Swift `mokunSectionTitle()` (`App/MokunControls.swift`).
 * `style` is layout only.
 */

import type { CSSProperties, JSX, ReactNode } from "react";
import { fontStacks, paletteFor, type ThemeMode, sizeStyle } from "../theme/tokens.js";

export interface SectionTitleProps {
  mode: ThemeMode;
  as?: "span" | "div" | "h2" | "h3";
  /** Layout only. */
  style?: CSSProperties;
  children: ReactNode;
}

export function SectionTitle({
  mode,
  as: Tag = "h2",
  style,
  children
}: SectionTitleProps): JSX.Element {
  return (
    <Tag
      style={{
        margin: 0,
        fontFamily: fontStacks.chrome,
        ...sizeStyle("sectionTitle", "semibold"),
        color: paletteFor(mode).ink,
        ...style
      }}
    >
      {children}
    </Tag>
  );
}

/**
 * The one inline error line: a danger glyph and the message, `role="alert"`,
 * at caption or body size. Form and pane failures use this instead of a
 * hand-rolled `role="alert"` span; multi-line, actionable failures use
 * `NoticeCard`.
 */

import type { JSX, ReactNode } from "react";
import { PhosphorGlyph } from "../icons/PhosphorGlyph.js";
import { paletteFor, typeScale, type ThemeMode } from "../theme/tokens.js";

export interface InlineErrorProps {
  mode: ThemeMode;
  children: ReactNode;
  /** `caption` (12) in cards and rows; `body` (14) in a pane's own footer line. */
  size?: "caption" | "body";
  margin?: string | number;
  id?: string;
}

export function InlineError({
  mode,
  children,
  size = "caption",
  margin = 0,
  id
}: InlineErrorProps): JSX.Element {
  return (
    <span
      id={id}
      role="alert"
      style={{
        display: "flex",
        alignItems: "flex-start",
        gap: 6,
        margin,
        color: paletteFor(mode).danger,
        fontSize: size === "body" ? typeScale.body : typeScale.caption,
        lineHeight: 1.35
      }}
    >
      <span aria-hidden="true" style={{ display: "inline-flex", flexShrink: 0, paddingTop: 1 }}>
        <PhosphorGlyph id="warning" size={size === "body" ? 14 : 12} />
      </span>
      <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{children}</span>
    </span>
  );
}

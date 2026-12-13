/**
 * Shared status badge (origin chips, Local/Cloud tags, counts). One bordered
 * pill style; tone only shifts the text color.
 */

import type { JSX } from "react";
import { paletteFor, radii, type ThemeMode, sizeStyle } from "../theme/tokens.js";

export type BadgeTone = "muted" | "accent" | "success" | "warning" | "danger";

export interface BadgeProps {
  mode: ThemeMode;
  tone?: BadgeTone;
  children: string;
  /** Tooltip with the detail the pill abbreviates. */
  title?: string | undefined;
}

const TONE_COLORS = {
  muted: "inkMuted",
  accent: "accent",
  success: "success",
  warning: "warning",
  danger: "danger"
} as const;

export function Badge({ mode, tone = "muted", children, title }: BadgeProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <span
      title={title}
      style={{
        flexShrink: 0,
        ...sizeStyle("badge"),
        color: palette[TONE_COLORS[tone]],
        border: `1px solid ${palette.borderSoft}`,
        borderRadius: radii.row,
        padding: "0 6px"
      }}
    >
      {children}
    </span>
  );
}

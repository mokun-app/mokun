/**
 * The one indeterminate spinner — Swift `MokunSpinner`. `small` (16) stands
 * alone in a loading panel or next to a label; `mini` (10) sits inside rows,
 * chips and buttons. A `label` makes it an announced status; without one it
 * is decorative. The rotation is `.cx-spinner` in globals.css (zeroed under
 * reduced motion).
 */

import type { JSX } from "react";
import { PhosphorGlyph } from "../icons/PhosphorGlyph.js";

export const spinnerSizes = { small: 16, mini: 10 } as const;

export type SpinnerSize = keyof typeof spinnerSizes;

export interface SpinnerProps {
  size?: SpinnerSize;
  /** Accessible name; omit for a decorative spinner. */
  label?: string | undefined;
  /** `accent` by default; `muted` for quiet rows; `inherit` takes the parent's color. */
  tone?: "accent" | "muted" | "inherit";
  /** Space after the spinner when it precedes a label (inline-end margin). */
  gap?: number;
}

const TONE_COLOR = {
  accent: "var(--mokun-accent)",
  muted: "var(--mokun-ink-muted)",
  inherit: undefined
} as const;

export function Spinner({ size = "mini", label, tone = "accent", gap }: SpinnerProps): JSX.Element {
  return (
    <span
      className="cx-spinner"
      data-size={size}
      {...(label !== undefined ? { role: "status", "aria-label": label } : { "aria-hidden": true })}
      style={{ color: TONE_COLOR[tone], ...(gap !== undefined ? { marginInlineEnd: gap } : {}) }}
    >
      <PhosphorGlyph id="circle-notch" size={spinnerSizes[size]} />
    </span>
  );
}

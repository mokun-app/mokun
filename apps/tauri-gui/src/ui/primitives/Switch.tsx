/**
 * macOS 26 `Toggle(.switch)` replica. Geometry is measured from the Swift
 * parity captures (1× CSS px): `.controlSize(.small)` MCP rows render a
 * 44×20 track with a 26×16 capsule knob; the regular size (Skills rows,
 * DocSync) renders 54×24 with a 32×20 knob. Both inset the knob by 2 px.
 * Off track = system fill (black 10 % light / white 16 % dark, no stroke);
 * on track = the app tint (accent) unless a caller asks for success.
 */

import type { JSX } from "react";
import { paletteFor, withAlpha, type ThemeMode, motion, radii } from "../theme/tokens.js";

export interface SwitchProps {
  mode: ThemeMode;
  checked: boolean;
  disabled?: boolean;
  label: string;
  /** On-state fill. Swift switches take the app tint (accent). */
  tone?: "success" | "accent";
  /** Swift `.controlSize(.small)` vs regular. */
  size?: "small" | "regular";
  onToggle: () => void;
}

export const SWITCH_SIZE = {
  small: { width: 44, height: 20, knobWidth: 26, knobHeight: 16, inset: 2 },
  regular: { width: 54, height: 24, knobWidth: 32, knobHeight: 20, inset: 2 }
} as const;

export function Switch({
  mode,
  checked,
  disabled = false,
  label,
  tone = "accent",
  size = "regular",
  onToggle
}: SwitchProps): JSX.Element {
  const palette = paletteFor(mode);
  const onColor = tone === "success" ? palette.success : palette.accentFill;
  const dim = SWITCH_SIZE[size];
  const offTrack = mode === "dark" ? withAlpha("#FFFFFF", 0.16) : withAlpha(palette.shadowInk, 0.1);
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={onToggle}
      className="cx-switch"
      style={{
        width: dim.width,
        height: dim.height,
        padding: 0,
        borderRadius: radii.pill,
        background: checked ? onColor : offTrack,
        border: "none",
        boxShadow: checked
          ? `inset 0 0 0 0.5px ${withAlpha(palette.shadowInk, 0.08)}`
          : `inset 0 0.5px 1px ${withAlpha(palette.shadowInk, 0.06)}`,
        position: "relative",
        flexShrink: 0,
        opacity: disabled ? 0.55 : 1,
        transition: `background-color ${motion.standard}`
      }}
    >
      <span
        aria-hidden="true"
        style={{
          position: "absolute",
          top: dim.inset,
          left: checked ? dim.width - dim.knobWidth - dim.inset : dim.inset,
          width: dim.knobWidth,
          height: dim.knobHeight,
          borderRadius: radii.pill,
          background: "#fff",
          boxShadow: `0 0.5px 1.5px ${withAlpha(palette.shadowInk, 0.22)}, 0 1px 3px ${withAlpha(palette.shadowInk, 0.08)}`,
          transition: `left ${motion.standard}`
        }}
      />
    </button>
  );
}

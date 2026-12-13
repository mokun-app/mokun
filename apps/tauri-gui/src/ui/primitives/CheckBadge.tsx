/**
 * A chosen row's mark: a solid apricot disc with the on-accent check (Swift `MokunCheckBadge`).
 * Solid shapes take `accentFill`, never the text accent. Hidden from assistive technology
 * unless a `label` names the state; the row's own role usually says it already.
 */

import type { JSX } from "react";
import { PhosphorGlyph } from "../icons/PhosphorGlyph.js";
import { iconSizes, paletteFor, type ThemeMode } from "../theme/tokens.js";

export function CheckBadge({
  mode,
  size = 16,
  label
}: {
  mode: ThemeMode;
  size?: number;
  label?: string;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <span
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      style={{
        width: size,
        height: size,
        borderRadius: "50%",
        background: palette.accentFill,
        color: palette.onAccent,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0
      }}
    >
      <PhosphorGlyph id="check" size={iconSizes.chevron} />
    </span>
  );
}

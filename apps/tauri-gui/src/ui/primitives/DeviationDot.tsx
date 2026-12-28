import type { JSX } from "react";
import { iconSizes, paletteFor, radii, type ThemeMode } from "../theme/tokens.js";

/**
 * "This differs from the app": under a project's setting, and at the section that holds it, where no
 * text beside it says so and `label` does.
 */
export function DeviationDot({ mode, label }: { mode: ThemeMode; label?: string }): JSX.Element {
  return (
    <span
      {...(label ? { role: "img", "aria-label": label } : { "aria-hidden": true })}
      style={{
        width: iconSizes.statusDot,
        height: iconSizes.statusDot,
        borderRadius: radii.pill,
        background: paletteFor(mode).accent,
        flexShrink: 0
      }}
    />
  );
}

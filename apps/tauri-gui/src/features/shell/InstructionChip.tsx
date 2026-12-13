/**
 * Swift `WorkspaceInstructionFile` capsule — AGENTS.md / Instructions chip
 * beside switcher and welcome recent subtitles.
 */

import type { JSX } from "react";
import { withAlpha, radii, lineHeights, sizeStyle } from "../../ui/theme/tokens.js";

export function InstructionChip({
  name,
  muted,
  panelMuted
}: {
  name: string;
  muted: string;
  panelMuted: string;
}): JSX.Element {
  return (
    <span
      style={{
        flexShrink: 0,
        ...sizeStyle("badge", "semibold"),
        color: muted,
        padding: "0 6px",
        height: 16,
        lineHeight: lineHeights.bodySmall,
        borderRadius: radii.pill,
        background: withAlpha(panelMuted, 0.9)
      }}
    >
      {name}
    </span>
  );
}

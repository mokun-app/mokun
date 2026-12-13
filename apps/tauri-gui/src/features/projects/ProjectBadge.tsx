/**
 * Rounded tile showing a project's Phosphor icon over its chosen color.
 * Mirrors `ProjectIconBadge` in `App/ProjectAppearance.swift`; the glyph comes
 * from the bundled Phosphor regular font by codepoint.
 */

import type { JSX } from "react";
import { projectColorHex, projectIconGlyph } from "../../domain/project-appearance.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";

export interface ProjectBadgeProps {
  mode: ThemeMode;
  iconId?: string | null | undefined;
  colorId?: string | null | undefined;
  size?: number;
  glyphSize?: number;
  emphasized?: boolean;
}

export function ProjectBadge({
  mode,
  iconId,
  colorId,
  size = 34,
  glyphSize = 16,
  emphasized = false
}: ProjectBadgeProps): JSX.Element {
  const color = projectColorHex(colorId, mode);
  return (
    <span
      aria-hidden="true"
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        width: size,
        height: size,
        borderRadius: size * 0.3,
        background: `${color}${emphasized ? "38" : "24"}`,
        color,
        fontFamily: "Phosphor",
        fontSize: glyphSize,
        lineHeight: 1,
        flexShrink: 0
      }}
    >
      {projectIconGlyph(iconId)}
    </span>
  );
}

/**
 * The faint blueprint grid around the start page's heading: hairlines every
 * `cell`, a stronger line every `majorEvery` cells, centered on the page. It
 * frames the text, never runs through it: a soft clearing sits under the
 * heading and subtitle, and the grid fades out downward. Ink at a few
 * percent, so it follows light and dark. Mirrors Mac `DesignBlueprintGrid.swift`
 * (same metrics).
 */

import type { JSX } from "react";

import { paletteFor, withAlpha, type ThemeMode } from "../../ui/theme/tokens.js";

export const BLUEPRINT_GRID = {
  cell: 24,
  majorEvery: 4,
  minorAlpha: 0.07,
  majorAlpha: 0.13,
  height: 520,
  /** The clearing under heading + subtitle (Swift `clearing` / `clearingCenterY`). */
  clearingWidth: 720,
  clearingHeight: 260,
  clearingCenterY: 75
} as const;

const { clearingWidth, clearingHeight, clearingCenterY } = BLUEPRINT_GRID;
const CLEARING = `radial-gradient(ellipse ${clearingWidth / 2}px ${clearingHeight / 2}px at 50% ${clearingCenterY}px, transparent 45%, black 100%)`;
const FADE =
  "linear-gradient(to bottom, black 0%, color-mix(in srgb, black 70%, transparent) 45%, transparent 100%)";
const MASK = `${CLEARING}, ${FADE}`;

export function DesignBlueprintGrid(props: { mode: ThemeMode }): JSX.Element {
  const palette = paletteFor(props.mode);
  const { cell, majorEvery, minorAlpha, majorAlpha, height } = BLUEPRINT_GRID;
  const major = cell * majorEvery;
  const minorLine = withAlpha(palette.ink, minorAlpha);
  const majorLine = withAlpha(palette.ink, majorAlpha);
  const line = (color: string, width: number, direction: "to right" | "to bottom"): string =>
    `linear-gradient(${direction}, ${color} ${width}px, transparent ${width}px)`;
  return (
    <div
      aria-hidden="true"
      data-testid="design-blueprint-grid"
      style={{
        position: "absolute",
        insetInline: 0,
        top: 0,
        height,
        pointerEvents: "none",
        backgroundImage: [
          line(majorLine, 1, "to right"),
          line(majorLine, 1, "to bottom"),
          line(minorLine, 1, "to right"),
          line(minorLine, 1, "to bottom")
        ].join(", "),
        backgroundSize: `${major}px ${major}px, ${major}px ${major}px, ${cell}px ${cell}px, ${cell}px ${cell}px`,
        // Centered so the heading's column sits on a major line, as on the Mac.
        backgroundPosition: "center top",
        maskImage: MASK,
        WebkitMaskImage: MASK,
        maskComposite: "intersect",
        WebkitMaskComposite: "source-in"
      }}
    />
  );
}

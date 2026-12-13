/**
 * The titlebar's one quiet "view" group (Swift `ShellViewGroup`): a thin hairline capsule with a
 * segment per panel the surface offers — Browser, Terminal (code surface), Inspector (the page
 * panel in the Design tab). A segment whose panel is open carries the muted selected fill; the
 * others stay muted. Omitted when no segment is offered.
 */

import type { JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { paletteFor, withAlpha, type ThemeMode, radii, iconSizes } from "../../ui/theme/tokens.js";

/**
 * Capsule 24 high, segments 26 × 22 inside its hairline.
 * @provenance design
 */
export const VIEW_GROUP = { height: 24, segmentWidth: 26, segmentHeight: 22 } as const;

export interface ViewGroupSegment {
  id: "browser" | "terminal" | "inspector";
  label: string;
  glyph: string;
  open: boolean;
  mirrored?: boolean;
  /** An accent dot: the conversation has a page open while the pane is closed. */
  dot?: boolean;
  onToggle: () => void;
}

export function TitlebarViewGroup({
  mode,
  segments
}: {
  mode: ThemeMode;
  segments: readonly ViewGroupSegment[];
}): JSX.Element | null {
  if (segments.length === 0) return null;
  const palette = paletteFor(mode);
  return (
    <div
      role="group"
      data-view-group=""
      style={{
        display: "inline-flex",
        alignItems: "center",
        height: VIEW_GROUP.height,
        boxSizing: "border-box",
        padding: 1,
        borderRadius: radii.row,
        boxShadow: `inset 0 0 0 1px ${withAlpha(palette.borderSoft, 0.9)}`,
        pointerEvents: "auto"
      }}
    >
      {segments.map((segment) => (
        <span key={segment.id} style={{ position: "relative", display: "inline-flex" }}>
          <button
            type="button"
            aria-label={segment.label}
            aria-pressed={segment.open}
            title={segment.label}
            data-segment={segment.id}
            className="cx-chrome-btn"
            onClick={segment.onToggle}
            style={{
              width: VIEW_GROUP.segmentWidth,
              height: VIEW_GROUP.segmentHeight,
              padding: 0,
              border: "none",
              borderRadius: radii.segment,
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              color: segment.open ? palette.ink : palette.inkMuted,
              background: segment.open ? palette.panelMuted : "transparent"
            }}
          >
            <span
              style={{
                display: "inline-flex",
                transform: segment.mirrored ? "scaleX(-1)" : undefined
              }}
            >
              <PhosphorGlyph id={segment.glyph} size={iconSizes.control} />
            </span>
          </button>
          {segment.dot ? (
            <span
              aria-hidden="true"
              data-browser-activity=""
              style={{
                position: "absolute",
                top: 3,
                right: 3,
                width: 6,
                height: 6,
                borderRadius: radii.pill,
                background: palette.accentFill,
                pointerEvents: "none"
              }}
            />
          ) : null}
        </span>
      ))}
    </div>
  );
}

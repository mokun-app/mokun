/**
 * Inspector tab-cluster look at toolbar scale — Swift `MokunSegmentedControl`:
 * muted rounded track, the selected segment raised on the panel fill with an
 * accent glyph or label. A radiogroup: arrow keys (and Home / End) move the
 * selection and the focus with it.
 */

import type { JSX, KeyboardEvent } from "react";
import { PhosphorGlyph } from "../icons/PhosphorGlyph.js";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  motion,
  controlSizes,
  iconSizes,
  opacity,
  weights
} from "../theme/tokens.js";

/** Settings track padding inside its 1 px border. @provenance design */
const SETTINGS_TRACK_INSET = 2;
/** A settings segment fills the track: field height less padding and border on both sides. */
const SETTINGS_SEGMENT_HEIGHT = controlSizes.settingsControl - (SETTINGS_TRACK_INSET + 1) * 2;

export interface Segment<T extends string> {
  value: T;
  /** Accessible name; also the tooltip unless the visible text already says it. */
  label: string;
  glyph?: string;
  /** A tooltip in place of the label: why the segment waits. */
  help?: string;
  /** Visible text; omitted → icon-only segment. */
  title?: string;
  /** Cannot be chosen (and keyboard moves skip it). */
  disabled?: boolean;
  /** A visible text longer than this many px ends in an ellipsis; the label is then always the tooltip. */
  truncateAt?: number;
}

export interface SegmentedControlProps<T extends string> {
  mode: ThemeMode;
  label: string;
  segments: readonly Segment<T>[];
  /** Null: none is selected (a value the segments do not name); the first stays the keyboard's way in. */
  value: T | null;
  onChange: (value: T) => void;
  /**
   * `settings`: 14 px labels and wider segments — the track is as tall as the
   * settings text fields and menus beside it (Swift `MokunSegmentedControl` `.settings`).
   */
  scale?: "toolbar" | "settings";
  /**
   * The track spans its container and the segments share it equally (a panel's tabs); a
   * segment whose label would clip (a long German word) takes the width it needs.
   */
  fill?: boolean;
}

/** The label as a tooltip only where it adds to what the segment shows: an icon, or other words. */
function segmentTooltip(segment: Segment<string>): string | undefined {
  if (segment.truncateAt !== undefined) return segment.label;
  const shown = segment.title?.trim().toLowerCase();
  return shown && shown.includes(segment.label.trim().toLowerCase()) ? undefined : segment.label;
}

export function SegmentedControl<T extends string>({
  mode,
  label,
  segments,
  value,
  onChange,
  scale = "toolbar",
  fill = false
}: SegmentedControlProps<T>): JSX.Element {
  const settings = scale === "settings";
  const palette = paletteFor(mode);
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    const last = segments.length - 1;
    const index = segments.findIndex((segment) => segment.value === value);
    const target =
      event.key === "ArrowRight" || event.key === "ArrowDown"
        ? (index + 1) % segments.length
        : event.key === "ArrowLeft" || event.key === "ArrowUp"
          ? (index - 1 + segments.length) % segments.length
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    const next = target === null ? undefined : segments[target];
    if (!next || next.disabled) return;
    event.preventDefault();
    onChange(next.value);
    event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')[target ?? 0]?.focus();
  };
  return (
    <div
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
      style={{
        display: fill ? "flex" : "inline-flex",
        gap: 4,
        // Settings: 2 + 1 px border around the segment keeps the track at the field height.
        padding: settings ? SETTINGS_TRACK_INSET : 4,
        flexShrink: 0,
        ...(fill ? { width: "100%", boxSizing: "border-box" as const } : {}),
        borderRadius: radii.tile,
        background: withAlpha(palette.panelMuted, opacity.dimmed),
        border: `1px solid ${withAlpha(palette.borderSoft, 0.65)}`
      }}
    >
      {segments.map((segment, at) => {
        const selected = segment.value === value;
        const entry = selected || (value === null && at === 0);
        return (
          <button
            key={segment.value}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={segment.label}
            title={segment.help ?? segmentTooltip(segment)}
            tabIndex={entry ? 0 : -1}
            disabled={segment.disabled}
            className="cx-segment"
            onClick={() => onChange(segment.value)}
            style={{
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
              minWidth: fill ? "max-content" : settings ? 56 : controlSizes.segment,
              ...(fill ? { flex: "1 1 0" } : {}),
              height: settings ? SETTINGS_SEGMENT_HEIGHT : controlSizes.segment,
              padding: segment.title ? (fill ? "0 6px" : settings ? "0 16px" : "0 14px") : 0,
              borderRadius: radii.segment,
              fontSize: settings ? 14 : 13,
              whiteSpace: "nowrap",
              fontWeight: weights.semibold,
              opacity: segment.disabled ? opacity.dimmed : 1,
              color: selected ? palette.ink : palette.inkMuted,
              background: selected ? palette.panelBackground : "transparent",
              border: `1px solid ${selected ? withAlpha(palette.borderSoft, opacity.nearSolid) : "transparent"}`,
              boxShadow: selected ? `0 1px 2px ${withAlpha(palette.shadowInk, 0.06)}` : "none",
              transition: `background ${motion.standard}, border-color ${motion.standard}, color ${motion.quick}, box-shadow ${motion.standard}`
            }}
          >
            {segment.glyph ? <PhosphorGlyph id={segment.glyph} size={iconSizes.control} /> : null}
            {segment.title ? (
              <span
                style={
                  fill || segment.truncateAt !== undefined
                    ? {
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        ...(segment.truncateAt !== undefined
                          ? { maxWidth: segment.truncateAt }
                          : {})
                      }
                    : undefined
                }
              >
                {segment.title}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

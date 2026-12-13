/**
 * The one chip: a small bordered pill that names a thing or a state — Swift
 * `MokunChip` (`App/MokunChip.swift`). Size (compact 24, regular 28), tone, an
 * optional leading glyph, an optional remove button and a selected state; the
 * children decide the rest. Pass `onClick` for a chip that acts (the whole chip is
 * the button; with `onRemove` too, its label is); without it the chip is a static label. A chip that must itself
 * be a `<li>` or a `<button>` takes `chipStyle` instead.
 */

import type { CSSProperties, JSX, ReactNode } from "react";
import { PhosphorGlyph } from "../icons/PhosphorGlyph.js";
import {
  chipSpec,
  controlSizes,
  fontStacks,
  iconSizes,
  opacity,
  paletteFor,
  radii,
  typeScale,
  withAlpha,
  type ThemeMode,
  weights
} from "../theme/tokens.js";

export type ChipTone = "neutral" | "accent" | "success" | "warning" | "danger";
export type ChipSize = "compact" | "regular";

export interface ChipLook {
  tone?: ChipTone;
  size?: ChipSize;
  selected?: boolean;
}

export interface ChipProps extends ChipLook {
  mode: ThemeMode;
  /** Phosphor glyph id before the label. */
  glyph?: string;
  /** Adds a trailing × button with this accessible label. */
  onRemove?: () => void;
  removeLabel?: string;
  onClick?: () => void;
  /** With `onClick` and no remove button: the chip cannot be used right now. */
  disabled?: boolean;
  /** With `onClick`: one of a group of exclusive choices (`radio`) instead of a toggle. */
  radio?: boolean;
  title?: string;
  /** Layout only (maxWidth, flexShrink, margin). */
  style?: CSSProperties;
  children: ReactNode;
}

/** The chip's look as a style. */
export function chipStyle(
  mode: ThemeMode,
  { tone = "neutral", size = "regular", selected = false }: ChipLook = {}
): CSSProperties {
  const palette = paletteFor(mode);
  const hue = tone === "neutral" ? (selected ? palette.accent : undefined) : palette[tone];
  return {
    display: "inline-flex",
    alignItems: "center",
    gap: chipSpec.gap,
    flex: "0 0 auto",
    minWidth: 0,
    boxSizing: "border-box",
    height: size === "regular" ? controlSizes.compactIcon : controlSizes.miniIcon,
    padding: `0 ${size === "regular" ? chipSpec.paddingRegular : chipSpec.paddingCompact}px`,
    fontFamily: fontStacks.chrome,
    fontSize: size === "regular" ? typeScale.caption : typeScale.badge,
    fontWeight: weights.medium,
    whiteSpace: "nowrap",
    color: hue ?? palette.inkSecondary,
    background: hue ? withAlpha(hue, opacity.tint) : palette.panelMuted,
    borderStyle: "solid",
    borderWidth: 1,
    borderColor: hue ? withAlpha(hue, opacity.faint) : palette.borderSoft,
    borderRadius: radii.tile
  };
}

export function Chip({
  mode,
  tone,
  size,
  glyph,
  selected = false,
  onRemove,
  removeLabel,
  onClick,
  disabled = false,
  radio = false,
  title,
  style,
  children
}: ChipProps): JSX.Element {
  const body = (
    <>
      {glyph ? (
        <span aria-hidden="true" style={{ display: "inline-flex" }}>
          <PhosphorGlyph id={glyph} size={iconSizes.inline} />
        </span>
      ) : null}
      {children}
    </>
  );
  const look = {
    ...chipStyle(mode, { ...(tone ? { tone } : {}), ...(size ? { size } : {}), selected }),
    ...style
  };
  if (onClick && !onRemove) {
    return (
      <button
        type="button"
        role={radio ? "radio" : undefined}
        aria-checked={radio ? selected : undefined}
        aria-pressed={radio ? undefined : selected}
        title={title}
        onClick={onClick}
        disabled={disabled}
        className="cx-chip"
        style={{
          ...look,
          cursor: "default",
          ...(disabled ? { opacity: opacity.dimmed } : {})
        }}
      >
        {body}
      </button>
    );
  }
  return (
    <span title={title} style={look}>
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: chipSpec.gap,
            minWidth: 0,
            color: "inherit",
            font: "inherit"
          }}
        >
          {body}
        </button>
      ) : (
        body
      )}
      {onRemove ? (
        <button
          type="button"
          aria-label={removeLabel}
          title={removeLabel}
          onClick={onRemove}
          style={{ display: "inline-flex", color: "inherit" }}
        >
          <PhosphorGlyph id="x" size={iconSizes.chevron} />
        </button>
      ) : null}
    </span>
  );
}

/**
 * Shared chrome controls — Swift `App/MokunControls.swift`: the borderless
 * toolbar button (hover fill from `.cx-chrome-btn`, accent while pressed),
 * its hairline separator, and the inspector-style heading tile. Every panel
 * header and toolbar uses these instead of local button styles.
 */

import type { ButtonHTMLAttributes, JSX } from "react";
import { PhosphorGlyph } from "../icons/PhosphorGlyph.js";
import { buttonSpec } from "../theme/button-spec.js";
import {
  paletteFor,
  radii,
  typeScale,
  withAlpha,
  type ThemeMode,
  iconSizes,
  opacity,
  weights
} from "../theme/tokens.js";

const toolbar = buttonSpec.toolbar;

/** Swift `MokunControlSize.toolbarButton`. */
export const TOOLBAR_BUTTON_SIZE = toolbar.size;

export interface ToolbarButtonProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "children" | "type"
> {
  mode: ThemeMode;
  /** Accessible name; also the tooltip. */
  label: string;
  glyph: string;
  /** Toggle state: accent glyph on a 12 % accent fill, `aria-pressed`. */
  pressed?: boolean;
  size?: number;
  /** Glyph point size (titlebar chrome uses 16 beside its window buttons). */
  glyphSize?: number;
  /**
   * Visible text beside the glyph (a labelled verb, Swift `MokunToolbarButton`
   * with a title); `label` stays the accessible name and tooltip.
   */
  text?: string | undefined;
  /** Opens a menu: a small trailing caret after the text. */
  menu?: boolean;
}

export function ToolbarButton({
  mode,
  label,
  glyph,
  pressed,
  size = TOOLBAR_BUTTON_SIZE,
  glyphSize = buttonSpec.text.glyph,
  text,
  menu,
  className,
  style,
  ...rest
}: ToolbarButtonProps): JSX.Element {
  const palette = paletteFor(mode);
  const wide = text !== undefined || menu === true;
  return (
    <button
      type="button"
      className={className ? `cx-chrome-btn ${className}` : "cx-chrome-btn"}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      {...(menu ? { "aria-haspopup": "menu" as const } : {})}
      {...rest}
      style={{
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        gap: wide ? toolbar.gap : undefined,
        flexShrink: 0,
        width: wide ? undefined : size,
        minWidth: size,
        height: size,
        padding: wide ? `0 ${toolbar.labelledPaddingX}px` : undefined,
        fontSize: wide ? typeScale.label : undefined,
        fontWeight: wide ? weights[toolbar.labelWeight] : undefined,
        whiteSpace: "nowrap",
        borderRadius: radii.toolbarButton,
        color: pressed ? palette.accent : palette.inkSecondary,
        background: pressed ? withAlpha(palette.accent, toolbar.active) : undefined,
        opacity: rest.disabled ? toolbar.disabled : 1,
        ...style
      }}
    >
      <PhosphorGlyph id={glyph} size={glyphSize} />
      {text !== undefined ? (
        <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>{text}</span>
      ) : null}
      {menu ? (
        <span aria-hidden="true" style={{ display: "inline-flex", color: palette.inkMuted }}>
          <PhosphorGlyph id="caret-down" size={iconSizes.chevron} />
        </span>
      ) : null}
    </button>
  );
}

export function ToolbarSeparator({ mode }: { mode: ThemeMode }): JSX.Element {
  return (
    <span
      aria-hidden="true"
      style={{
        width: 1,
        height: 16,
        margin: "0 4px",
        flexShrink: 0,
        background: withAlpha(paletteFor(mode).borderSoft, toolbar.separator)
      }}
    />
  );
}

/** Heading tile: accent glyph on a 12 % accent rounded square (Swift `MokunIconTile`). */
export function IconTile({
  mode,
  glyph,
  size = 30,
  glyphSize = 14,
  tint
}: {
  mode: ThemeMode;
  glyph: string;
  size?: number;
  /** Glyph point size; larger tiles (template gallery) scale it up. */
  glyphSize?: number;
  /** Defaults to the theme accent. */
  tint?: string;
}): JSX.Element {
  const color = tint ?? paletteFor(mode).accent;
  return (
    <span
      aria-hidden="true"
      style={{
        width: size,
        height: size,
        flexShrink: 0,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        borderRadius: radii.tile,
        color,
        background: withAlpha(color, opacity.tint)
      }}
    >
      <PhosphorGlyph id={glyph} size={glyphSize} />
    </span>
  );
}

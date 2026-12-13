/**
 * The colour swatches of the page panel: a radio swatch for the element's colour
 * (`DesignEditColor`), the "+N" fold cell, and a swatch that opens the system colour editor for one
 * of the page's colour tokens (`DesignPageLook`).
 */

import type { JSX } from "react";
import { colorInputValue } from "../../domain/design-edit.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  iconSizes,
  paletteFor,
  radii,
  sizeStyle,
  tileSizes,
  type ThemeMode
} from "../../ui/theme/tokens.js";

/**
 * Edge of a colour swatch.
 * @provenance design
 */
export const SWATCH_SIZE = tileSizes.sm;

/**
 * Gap between swatches.
 * @provenance design
 */
export const SWATCH_GAP = 8;

export const swatchGrid = {
  display: "grid",
  gridTemplateColumns: `repeat(auto-fill, ${SWATCH_SIZE}px)`,
  gap: SWATCH_GAP
} as const;

export function Swatch(props: {
  mode: ThemeMode;
  title: string;
  color: string;
  selected: boolean;
  onClick: () => void;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={props.selected}
      aria-label={props.title}
      title={props.title}
      onClick={props.onClick}
      style={{
        width: SWATCH_SIZE,
        height: SWATCH_SIZE,
        padding: 0,
        cursor: "default",
        borderRadius: radii.tile,
        background: props.color,
        border: `2px solid ${props.selected ? palette.accentFill : palette.borderSoft}`
      }}
    />
  );
}

/** A swatch of a page token: pressing it opens the colour editor of the system for that token. */
export function TokenSwatch(props: {
  mode: ThemeMode;
  title: string;
  value: string;
  onChange: (hex: string) => void;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <label
      title={props.title}
      style={{
        position: "relative",
        width: SWATCH_SIZE,
        height: SWATCH_SIZE,
        borderRadius: radii.tile,
        background: props.value,
        border: `2px solid ${palette.borderSoft}`,
        boxSizing: "border-box"
      }}
    >
      <input
        type="color"
        aria-label={props.title}
        value={colorInputValue(props.value)}
        onChange={(event) => props.onChange(event.target.value)}
        style={{
          position: "absolute",
          inset: 0,
          width: "100%",
          height: "100%",
          opacity: 0,
          cursor: "default"
        }}
      />
    </label>
  );
}

/** "+N" while the grid is folded, a chevron to fold it again. */
export function FoldCell(props: {
  mode: ThemeMode;
  hidden: number;
  expanded: boolean;
  title: string;
  onClick: () => void;
}): JSX.Element {
  const palette = paletteFor(props.mode);
  return (
    <button
      type="button"
      aria-expanded={props.expanded}
      aria-label={props.title}
      title={props.title}
      onClick={props.onClick}
      style={{
        ...sizeStyle("caption", "semibold"),
        width: SWATCH_SIZE,
        height: SWATCH_SIZE,
        padding: 0,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        cursor: "default",
        borderRadius: radii.tile,
        border: "none",
        background: palette.panelMuted,
        color: palette.inkSecondary,
        fontVariantNumeric: "tabular-nums"
      }}
    >
      {props.expanded ? (
        <PhosphorGlyph id="caret-up" size={iconSizes.caption} />
      ) : (
        `+${props.hidden}`
      )}
    </button>
  );
}

/**
 * One row of a switcher popover — Swift `ComposerPickerRow` (18 pt icon
 * column, 13 pt medium title, 11 pt subtitle, 6/8 insets, radius 8).
 */

import type { JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import {
  paletteFor,
  type ThemeMode,
  radii,
  iconSizes,
  lineHeights,
  sizeStyle,
  roleStyle
} from "../../ui/theme/tokens.js";

export function PickerRow({
  mode,
  icon,
  title,
  subtitle,
  destructive,
  onSelect
}: {
  mode: ThemeMode;
  icon: string;
  title: string;
  subtitle?: string;
  destructive?: boolean;
  onSelect: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <button
      type="button"
      role="menuitem"
      className="cx-hover-row"
      onClick={onSelect}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 10,
        width: "100%",
        // SF Symbol rows are ≥ 30 pt tall (14 pt semibold glyph + 6 pt insets).
        minHeight: 32,
        padding: "6px 8px",
        borderRadius: radii.row,
        textAlign: "start",
        color: destructive ? palette.danger : palette.ink
      }}
    >
      <span
        style={{
          width: 18,
          display: "inline-flex",
          justifyContent: "center",
          color: destructive ? palette.danger : palette.inkMuted,
          flexShrink: 0
        }}
      >
        <PhosphorGlyph id={icon} size={iconSizes.toolbar} />
      </span>
      <span style={{ display: "flex", flexDirection: "column", gap: 1, flex: 1, minWidth: 0 }}>
        <span style={{ ...roleStyle("body", "medium") }}>{title}</span>
        {subtitle ? (
          <span
            style={{
              ...sizeStyle("caption"),
              lineHeight: lineHeights.badge,
              color: palette.inkMuted
            }}
          >
            {subtitle}
          </span>
        ) : null}
      </span>
    </button>
  );
}

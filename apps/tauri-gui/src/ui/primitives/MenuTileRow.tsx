/**
 * Icon-tile menu row — Swift `ComposerMenuRow`
 * (`ChatComposerSurfacePickers.swift`): a 28×28 tile (8 px radius) holding
 * the glyph, a 13 px medium title (semibold when active), an optional 11 px
 * muted one-line subtitle, an optional count capsule, and a trailing
 * checkmark (active) or chevron (opens a sub-view). The row fills accent 7 %
 * while hovered, focused or active (9 px radius).
 *
 * Tiles are uniform and muted (panelMuted fill, inkSecondary glyph, neutral
 * count capsule); only the active row takes the accent (12 % fill, accent
 * glyph and capsule, checkmark). There is no per-row tint.
 *
 * One chrome for every such list: the composer "+" menu (`MenuTileRow`
 * buttons inside the composer popover) and rich `MenuList` entries (the
 * sidebar Customize menu), which render `MenuTileRowContent` inside the
 * menu's own roving-focus rows.
 */

import type { CSSProperties, JSX, ReactNode } from "react";
import { useId, useState } from "react";
import { PhosphorGlyph } from "../icons/PhosphorGlyph.js";
import {
  fontStacks,
  paletteFor,
  withAlpha,
  type ThemeMode,
  motion,
  radii,
  iconSizes,
  lineHeights,
  sizeStyle,
  roleStyle,
  weights
} from "../theme/tokens.js";

export const MENU_TILE_ROW_METRICS = {
  tile: 28,
  tileRadius: 8,
  /** Accent fill of the active row's tile and count capsule. */
  activeAlpha: 0.12,
  rowRadius: 9,
  hoverAlpha: 0.07
} as const;

export interface MenuTileRowContentProps {
  mode: ThemeMode;
  /** Phosphor id painted in the tile. */
  glyph: string;
  /** Custom artwork instead of the glyph (MCP logomark). */
  icon?: ReactNode;
  title: string;
  subtitle?: string | undefined;
  /** Id for `aria-describedby` on the owning row. */
  subtitleId?: string | undefined;
  /** Count capsule (enabled items). */
  badge?: string | undefined;
  /** Active rows show a checkmark; `chevron` rows open a sub-view. */
  trailing?: "check" | "chevron" | null;
  active?: boolean;
}

export function MenuTileRowContent({
  mode,
  glyph,
  icon,
  title,
  subtitle,
  subtitleId,
  badge,
  trailing = null,
  active = false
}: MenuTileRowContentProps): JSX.Element {
  const palette = paletteFor(mode);
  const m = MENU_TILE_ROW_METRICS;
  const chipFill = active ? withAlpha(palette.accent, m.activeAlpha) : palette.panelMuted;
  const chipInk = active ? palette.accent : palette.inkSecondary;
  return (
    <>
      <span
        aria-hidden="true"
        style={{
          width: m.tile,
          height: m.tile,
          flexShrink: 0,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: m.tileRadius,
          background: chipFill,
          color: chipInk
        }}
      >
        {icon ?? <PhosphorGlyph id={glyph} size={iconSizes.title} />}
      </span>
      <span style={{ display: "flex", flexDirection: "column", gap: 1, minWidth: 0, flex: 1 }}>
        <span
          style={{
            ...roleStyle("body", "inherit"),
            fontWeight: active ? weights.semibold : weights.medium,
            color: palette.ink,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {title}
        </span>
        {subtitle ? (
          <span
            id={subtitleId}
            style={{
              ...sizeStyle("caption"),
              lineHeight: lineHeights.badge,
              color: palette.inkMuted,
              overflow: "hidden",
              textOverflow: "ellipsis",
              whiteSpace: "nowrap"
            }}
          >
            {subtitle}
          </span>
        ) : null}
      </span>
      {badge ? (
        <span
          style={{
            flexShrink: 0,
            display: "inline-flex",
            alignItems: "center",
            height: 18,
            padding: "0 6px",
            borderRadius: radii.pill,
            ...sizeStyle("badge", "bold"),
            color: chipInk,
            background: chipFill
          }}
        >
          {badge}
        </span>
      ) : null}
      {trailing === "check" ? (
        <span aria-hidden="true" style={{ display: "inline-flex", color: palette.accent }}>
          <PhosphorGlyph id="check" size={iconSizes.inline} />
        </span>
      ) : trailing === "chevron" ? (
        <span aria-hidden="true" style={{ display: "inline-flex", color: palette.inkMuted }}>
          <PhosphorGlyph id="caret-right" size={iconSizes.tiny} />
        </span>
      ) : null}
    </>
  );
}

/** Row container chrome shared by the button row and rich `MenuList` entries. */
export function menuTileRowStyle(mode: ThemeMode, highlighted: boolean): CSSProperties {
  const palette = paletteFor(mode);
  return {
    display: "flex",
    alignItems: "center",
    gap: 10,
    width: "100%",
    boxSizing: "border-box",
    padding: "6px 6px",
    borderRadius: MENU_TILE_ROW_METRICS.rowRadius,
    background: highlighted
      ? withAlpha(palette.accent, MENU_TILE_ROW_METRICS.hoverAlpha)
      : "transparent",
    color: palette.ink,
    fontFamily: fontStacks.chrome,
    textAlign: "start",
    transition: `background ${motion.quick}`
  };
}

export interface MenuTileRowProps extends Omit<MenuTileRowContentProps, "subtitleId"> {
  role?: "menuitem" | "menuitemradio";
  onSelect: () => void;
  disabled?: boolean;
}

/** Button form for popovers that own roving focus over `[data-popover-item]`. */
export function MenuTileRow({
  role = "menuitem",
  onSelect,
  disabled = false,
  ...content
}: MenuTileRowProps): JSX.Element {
  const [hovered, setHovered] = useState(false);
  const subtitleId = useId();
  const active = content.active === true;
  return (
    <button
      type="button"
      role={role}
      aria-label={content.title}
      aria-describedby={content.subtitle ? subtitleId : undefined}
      aria-checked={role === "menuitemradio" ? active : undefined}
      data-popover-item=""
      data-focus-own=""
      disabled={disabled}
      onClick={onSelect}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setHovered(true)}
      onBlur={() => setHovered(false)}
      style={{
        ...menuTileRowStyle(content.mode, hovered || active),
        opacity: disabled ? 0.45 : 1
      }}
    >
      <MenuTileRowContent {...content} subtitleId={subtitleId} />
    </button>
  );
}

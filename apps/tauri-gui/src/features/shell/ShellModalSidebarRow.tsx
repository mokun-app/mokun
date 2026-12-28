import type { JSX } from "react";
import { uiText } from "../../i18n/ui-text.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { DeviationDot } from "../../ui/primitives/DeviationDot.js";
import { modalSidebarMetrics } from "../../ui/theme/modal-sidebar-metrics.js";
import {
  controlSizes,
  fontStacks,
  iconSizes,
  paletteFor,
  radii,
  selectedRowCardStyle,
  sidebarDerivedColors,
  sizeStyle,
  weights,
  type ThemeMode
} from "../../ui/theme/tokens.js";

/**
 * Swift `ShellModalSidebarRow`: a glyph and a 14 px title in a 36 px row, the
 * main sidebar's raised card on the selected pane, optional hit count.
 */
export function ShellModalSidebarRow({
  mode,
  title,
  glyph,
  selected,
  marked = false,
  badgeCount = 0,
  onSelect
}: {
  mode: ThemeMode;
  title: string;
  glyph: string;
  selected: boolean;
  /** Something behind the row differs from the app. */
  marked?: boolean;
  badgeCount?: number;
  onSelect: () => void;
}): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <button
      type="button"
      aria-current={selected ? "page" : undefined}
      onClick={onSelect}
      className={selected ? undefined : "cx-hover-row"}
      style={{
        display: "flex",
        alignItems: "center",
        gap: modalSidebarMetrics.iconGap,
        flexShrink: 0,
        height: controlSizes.row,
        padding: `0 ${modalSidebarMetrics.rowInset}px`,
        borderRadius: radii.tile,
        textAlign: "start",
        fontFamily: fontStacks.chrome,
        ...sizeStyle("body"),
        fontWeight: selected ? weights.semibold : weights.regular,
        color: palette.ink,
        ...selectedRowCardStyle(sidebarDerivedColors(palette), selected)
      }}
    >
      <span
        style={{
          width: modalSidebarMetrics.iconColumn,
          flexShrink: 0,
          display: "inline-flex",
          justifyContent: "center",
          color: selected ? palette.ink : palette.inkMuted
        }}
      >
        <PhosphorGlyph id={glyph} size={iconSizes.toolbar} />
      </span>
      <span
        style={{
          flex: 1,
          minWidth: 0,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap"
        }}
      >
        {title}
      </span>
      {marked ? <DeviationDot mode={mode} label={uiText("shellSecurity.onlyHere")} /> : null}
      {badgeCount > 0 ? (
        <span
          style={{
            ...sizeStyle("caption", "regular"),
            fontVariantNumeric: "tabular-nums",
            color: palette.inkMuted
          }}
        >
          {badgeCount}
        </span>
      ) : null}
    </button>
  );
}

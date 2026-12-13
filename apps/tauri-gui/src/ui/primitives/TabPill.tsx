/**
 * One tab of a strip — Swift `MokunTabPill` (`App/MokunControls.swift`):
 * leading glyph, label, close × on hover or while active; the active tab is
 * raised on the panel fill with a soft stroke. Used by the terminal drawer
 * and the browser pane; the strip around it owns `role="tablist"`.
 */

import type { JSX, ReactNode } from "react";
import { PhosphorGlyph } from "../icons/PhosphorGlyph.js";
import {
  iconSizes,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  lineHeights,
  sizeStyle,
  weights
} from "../theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export interface TabPillProps {
  mode: ThemeMode;
  label: string;
  active: boolean;
  /** Glyph or spinner before the label. */
  leading: ReactNode;
  onSelect: () => void;
  onClose: () => void;
  /** Tooltip of the tab (defaults to the label). */
  title?: string;
  /** Long titles truncate at this width. */
  maxLabelWidth?: number;
}

export function TabPill({
  mode,
  label,
  active,
  leading,
  onSelect,
  onClose,
  title,
  maxLabelWidth
}: TabPillProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <span
      className="cx-hover-row"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        flexShrink: 0,
        padding: "4px 10px",
        borderRadius: radii.toolbarButton,
        background: active ? palette.panelBackground : "transparent",
        border: `1px solid ${active ? withAlpha(palette.borderSoft, 0.85) : "transparent"}`
      }}
    >
      <button
        type="button"
        role="tab"
        aria-selected={active}
        title={title ?? label}
        onClick={onSelect}
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
          minWidth: 0,
          color: active ? palette.ink : palette.inkMuted,
          ...sizeStyle("caption"),
          lineHeight: lineHeights.badge,
          fontWeight: active ? weights.semibold : weights.medium
        }}
      >
        {leading}
        <span
          style={{
            maxWidth: maxLabelWidth,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap"
          }}
        >
          {label}
        </span>
      </button>
      <button
        type="button"
        aria-label={uiText("app.ui.closeNamed", { label })}
        title={uiText("app.ui.closeTab")}
        onClick={onClose}
        className={active ? undefined : "cx-row-actions"}
        style={{
          width: 14,
          height: 14,
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: radii.pill,
          color: palette.inkSecondary,
          background: withAlpha(palette.panelMuted, 0.5)
        }}
      >
        <PhosphorGlyph id="x" size={iconSizes.chevron} />
      </button>
    </span>
  );
}

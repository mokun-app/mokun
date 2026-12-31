/**
 * One inspector slot as a quiet icon button — the header's and the rail's share it. A selected slot
 * gets the muted panel fill and an ink icon; the label is the tooltip and the accessible name. A
 * disabled slot stays in place, dimmed, its reason as the tooltip.
 */

import type { JSX } from "react";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { uiText } from "../../i18n/ui-text.js";
import {
  paletteFor,
  type ThemeMode,
  motion,
  controlSizes,
  radii,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import type { InspectorPanel, InspectorSlot } from "../../application/inspector-slots.js";

/** Phosphor stand-ins for the Swift `InspectorTab.icon` SF Symbols. */
export const SLOT_GLYPHS: Record<InspectorPanel, string> = {
  overview: "squares-four",
  folder: "folder",
  changes: "git-branch",
  agents: "robot",
  runlog: "play-circle"
};

export interface InspectorSlotButtonProps {
  mode: ThemeMode;
  slot: InspectorSlot;
  /** Unread dot (never on the selected slot). */
  dot: boolean;
  /** Running count on a backing at the bottom-right corner; zero shows none. */
  count: number;
  onSelect: (panel: InspectorPanel) => void;
}

/**
 * The running count reads on the icon: 11 px bold accent on a panel-colored backing, at the
 * button's bottom-right corner, pushed out by this much.
 * @provenance design
 */
const COUNT_OFFSET = 2;

/**
 * Height of the count's backing.
 * @provenance design
 */
const COUNT_MIN_HEIGHT = 15;

function accessibleName(label: string, dot: boolean, count: number): string {
  if (dot) return uiText("inspector.panelNew", { label });
  return count > 0 ? `${label} (${count})` : label;
}

export function InspectorSlotButton({
  mode,
  slot,
  dot,
  count,
  onSelect
}: InspectorSlotButtonProps): JSX.Element {
  const palette = paletteFor(mode);
  const { panel, label, enabled, selected, reason } = slot;
  const size = controlSizes.compactIcon;
  return (
    // The tooltip sits on the wrapper: a disabled button shows none of its own.
    <span title={enabled ? label : (reason ?? label)} style={{ display: "inline-flex" }}>
      <button
        type="button"
        role="tab"
        aria-selected={selected}
        aria-label={accessibleName(label, dot, count)}
        disabled={!enabled}
        data-slot={panel}
        onClick={() => onSelect(panel)}
        className="cx-inspector-tab"
        style={{
          position: "relative",
          width: size,
          height: size,
          padding: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: radii.row,
          border: "none",
          opacity: enabled ? 1 : 0.35,
          cursor: "default",
          color: selected ? palette.ink : palette.inkMuted,
          background: selected ? palette.panelMuted : "transparent",
          transition: `background ${motion.standard}, color ${motion.quick}`
        }}
      >
        <PhosphorGlyph id={SLOT_GLYPHS[panel]} size={iconSizes.toolbar} />
        {count > 0 ? (
          <span
            aria-hidden="true"
            data-role="tab-badge"
            style={{
              position: "absolute",
              bottom: -COUNT_OFFSET,
              insetInlineEnd: -COUNT_OFFSET,
              minHeight: COUNT_MIN_HEIGHT,
              boxSizing: "border-box",
              padding: "0 4px",
              display: "inline-flex",
              alignItems: "center",
              borderRadius: radii.inlineCode,
              background: palette.panelBackground,
              ...sizeStyle("badge", "bold"),
              lineHeight: 1,
              fontVariantNumeric: "tabular-nums",
              color: palette.inkSecondary
            }}
          >
            {count}
          </span>
        ) : dot ? (
          <span
            aria-hidden="true"
            style={{
              position: "absolute",
              bottom: 3,
              insetInlineEnd: 3,
              width: 6,
              height: 6,
              borderRadius: "50%",
              background: palette.accent
            }}
          />
        ) : null}
      </button>
    </span>
  );
}

/**
 * The strip above the page while the agent shows it as another device or color
 * scheme (`viewport` action): what is emulated, and a button that gives the
 * pane its own size back (`browserPaneNavigate` `resetEmulation`). Absent
 * while the page follows the pane.
 */

import type { JSX } from "react";
import { describeBrowserEmulation, type BrowserEmulationView } from "../../domain/browser-pane.js";
import { PhosphorGlyph } from "../../ui/icons/PhosphorGlyph.js";
import { ToolbarButton } from "../../ui/primitives/ToolbarButton.js";
import {
  paletteFor,
  withAlpha,
  type ThemeMode,
  iconSizes,
  sizeStyle
} from "../../ui/theme/tokens.js";
import { uiText } from "../../i18n/ui-text.js";

export interface BrowserEmulationBarProps {
  mode: ThemeMode;
  emulation: BrowserEmulationView;
  onReset: () => void;
}

const DEVICE_GLYPHS = { mobile: "device-mobile", tablet: "device-tablet" } as const;

export function BrowserEmulationBar({
  mode,
  emulation,
  onReset
}: BrowserEmulationBarProps): JSX.Element {
  const palette = paletteFor(mode);
  const summary = describeBrowserEmulation(emulation);
  const glyph =
    emulation.device === "mobile" || emulation.device === "tablet"
      ? DEVICE_GLYPHS[emulation.device]
      : emulation.device === "custom"
        ? "desktop"
        : "circle-half";
  return (
    <div
      role="status"
      aria-label={uiText("browser.pane.emulationStatus", { description: summary })}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        flexShrink: 0,
        padding: "4px 12px",
        background: withAlpha(palette.accent, 0.08)
      }}
    >
      <span style={{ display: "inline-flex", color: palette.accent }}>
        <PhosphorGlyph id={glyph} size={iconSizes.inline} />
      </span>
      <span
        style={{
          flex: 1,
          minWidth: 0,
          ...sizeStyle("caption", "semibold"),
          color: palette.inkSecondary,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap"
        }}
      >
        {summary}
      </span>
      <ToolbarButton
        mode={mode}
        label={uiText("browser.pane.emulationReset")}
        glyph="arrow-counter-clockwise"
        text={uiText("browser.pane.emulationReset")}
        onClick={onReset}
      />
    </div>
  );
}

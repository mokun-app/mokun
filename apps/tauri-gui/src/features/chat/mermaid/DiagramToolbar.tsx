/**
 * Hover / focus toolbar of a diagram block, overlaid top-trailing (always
 * shown on touch devices): Diagram | Code toggle, copy source, export, open
 * the viewer. Every control carries an accessible name and tooltip.
 */

import type { JSX } from "react";
import { PopupMenuButton } from "../../../ui/primitives/PopupMenuButton.js";
import { PhosphorGlyph } from "../../../ui/icons/PhosphorGlyph.js";
import { ToolbarButton } from "../../../ui/primitives/ToolbarButton.js";
import {
  motion,
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  layers,
  iconSizes
} from "../../../ui/theme/tokens.js";
import { uiText } from "../../../i18n/ui-text.js";

export type DiagramView = "diagram" | "code";
export type DiagramExportFormat = "svg" | "png";

/** Compact icon button inside the overlay pill (`controlSizes.miniIcon`). @provenance derived */
const BUTTON_SIZE = 24;

export interface DiagramToolbarProps {
  mode: ThemeMode;
  visible: boolean;
  view: DiagramView;
  copied: boolean;
  /** Inline-end offset that clears another overlay (the code block's copy chip). */
  endInset?: number;
  onView: (view: DiagramView) => void;
  onCopy: () => void;
  onExport: (format: DiagramExportFormat) => void;
  onOpenViewer: () => void;
}

export function DiagramToolbar({
  mode,
  visible,
  view,
  copied,
  endInset = 6,
  onView,
  onCopy,
  onExport,
  onOpenViewer
}: DiagramToolbarProps): JSX.Element {
  const palette = paletteFor(mode);
  return (
    <div
      role="toolbar"
      aria-label={uiText("chat.diagram.label")}
      style={{
        position: "absolute",
        top: 6,
        insetInlineEnd: endInset,
        zIndex: layers.content,
        display: "inline-flex",
        alignItems: "center",
        gap: 2,
        padding: 2,
        borderRadius: radii.control,
        background: withAlpha(palette.chromeRaised, 0.94),
        border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`,
        opacity: visible ? 1 : 0,
        pointerEvents: visible ? "auto" : "none",
        transition: `opacity ${motion.quick}`
      }}
    >
      <ToolbarButton
        mode={mode}
        label={uiText("chat.diagram.showDiagram")}
        glyph="tree-structure"
        size={BUTTON_SIZE}
        pressed={view === "diagram"}
        onClick={() => onView("diagram")}
      />
      <ToolbarButton
        mode={mode}
        label={uiText("chat.diagram.showCode")}
        glyph="code"
        size={BUTTON_SIZE}
        pressed={view === "code"}
        onClick={() => onView("code")}
      />
      {view === "diagram" ? (
        <ToolbarButton
          mode={mode}
          label={copied ? uiText("chat.common.copied") : uiText("chat.diagram.copySource")}
          glyph={copied ? "check" : "copy"}
          size={BUTTON_SIZE}
          onClick={onCopy}
          style={copied ? { color: palette.success } : undefined}
        />
      ) : null}
      <PopupMenuButton<DiagramExportFormat>
        mode={mode}
        variant="plain"
        align="end"
        ariaLabel={uiText("chat.diagram.export")}
        title={uiText("chat.diagram.export")}
        className="cx-chrome-btn"
        value={null}
        options={[
          { value: "svg", label: uiText("chat.diagram.exportSvg"), glyph: "file-code" },
          { value: "png", label: uiText("chat.diagram.exportPng"), glyph: "image" }
        ]}
        onSelect={onExport}
        trigger={<PhosphorGlyph id="export" size={iconSizes.inline} />}
        style={{
          width: BUTTON_SIZE,
          height: BUTTON_SIZE,
          justifyContent: "center",
          borderRadius: radii.toolbarButton,
          color: palette.inkMuted
        }}
      />
      <ToolbarButton
        mode={mode}
        label={uiText("chat.diagram.openViewer")}
        glyph="arrows-out"
        size={BUTTON_SIZE}
        onClick={onOpenViewer}
      />
    </div>
  );
}

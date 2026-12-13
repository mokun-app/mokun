/**
 * In-app diagram viewer: a large sheet over the chat. The diagram opens
 * fitted and is zoomed by giving its box a real pixel size (the scroll extents
 * stay true), so panning is plain scrolling — two-finger scroll, the wheel, or
 * a mouse drag. Pinch (ctrl+wheel on trackpads) and Ctrl/Cmd+wheel zoom toward
 * the cursor; +/- and the buttons zoom about the centre.
 */

import type { JSX } from "react";
import { useRef } from "react";
import { ModalDivider, ModalSurface } from "../../../ui/primitives/Dialog.js";
import { ToolbarButton } from "../../../ui/primitives/ToolbarButton.js";
import {
  paletteFor,
  radii,
  type ThemeMode,
  tileSizes,
  sizeStyle
} from "../../../ui/theme/tokens.js";
import { uiText } from "../../../i18n/ui-text.js";
import { VIEWER_ZOOM_STEP } from "./diagram-layout.js";
import type { RenderedDiagram } from "./diagram-renderer.js";
import { DiagramSvgHost } from "./DiagramSvgHost.js";
import { useDragPan } from "./use-drag-pan.js";
import { VIEWER_INSET, useViewerZoom } from "./use-viewer-zoom.js";

export interface DiagramViewerProps {
  mode: ThemeMode;
  diagram: RenderedDiagram;
  onClose: () => void;
}

export function DiagramViewer({ mode, diagram, onClose }: DiagramViewerProps): JSX.Element {
  const palette = paletteFor(mode);
  const viewportRef = useRef<HTMLDivElement>(null);
  const natural = diagram.size;
  const zoom = useViewerZoom(viewportRef, natural);
  const { scale } = zoom;
  const pan = useDragPan(viewportRef, { enabled: true, vertical: true });

  const textButton = (label: string, onClick: () => void, pressed: boolean): JSX.Element => (
    <button
      type="button"
      className="cx-chrome-btn"
      aria-pressed={pressed}
      onClick={onClick}
      style={{
        height: 24,
        padding: "0 8px",
        borderRadius: radii.toolbarButton,
        ...sizeStyle("label", "semibold"),
        color: pressed ? palette.accent : palette.inkSecondary
      }}
    >
      {label}
    </button>
  );

  return (
    <ModalSurface
      mode={mode}
      label={uiText("chat.diagram.viewer")}
      onDismiss={onClose}
      initialFocus={(panel) => panel.querySelector<HTMLElement>("[data-diagram-viewport]")}
      panelStyle={{
        width: "calc(100vw - 48px)",
        height: "calc(100vh - 48px)",
        display: "flex",
        flexDirection: "column",
        overflow: "hidden"
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 4,
          padding: "8px 10px",
          flexShrink: 0
        }}
      >
        <span
          style={{
            flex: 1,
            minWidth: 0,
            ...sizeStyle("label", "semibold"),
            color: palette.inkMuted
          }}
        >
          {uiText("chat.diagram.viewer")}
        </span>
        <ToolbarButton
          mode={mode}
          label={uiText("chat.diagram.zoomOut")}
          glyph="minus"
          size={tileSizes.sm}
          onClick={() => zoom.zoomBy(1 / VIEWER_ZOOM_STEP)}
        />
        <span
          aria-live="polite"
          style={{
            minWidth: 48,
            textAlign: "center",
            ...sizeStyle("label"),
            fontVariantNumeric: "tabular-nums",
            color: palette.inkSecondary
          }}
        >
          {Math.round(scale * 100)} %
        </span>
        <ToolbarButton
          mode={mode}
          label={uiText("chat.diagram.zoomIn")}
          glyph="plus"
          size={tileSizes.sm}
          onClick={() => zoom.zoomBy(VIEWER_ZOOM_STEP)}
        />
        {textButton(uiText("chat.diagram.fit"), zoom.fit, zoom.fitted)}
        {textButton(
          uiText("chat.diagram.actualSize"),
          () => zoom.zoomTo(1),
          !zoom.fitted && scale === 1
        )}
        <ToolbarButton
          mode={mode}
          label={uiText("app.ui.closeDialog")}
          glyph="x"
          size={tileSizes.sm}
          onClick={onClose}
        />
      </div>
      <ModalDivider mode={mode} />
      <div
        ref={viewportRef}
        data-diagram-viewport=""
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.metaKey || event.ctrlKey || event.altKey) return;
          if (zoom.handleKey(event.key)) event.preventDefault();
        }}
        {...pan.handlers}
        style={{
          flex: 1,
          minHeight: 0,
          display: "flex",
          overflow: "auto",
          direction: "ltr",
          padding: VIEWER_INSET,
          boxSizing: "border-box",
          cursor: pan.dragging ? "grabbing" : "grab",
          userSelect: pan.dragging ? "none" : undefined
        }}
      >
        <DiagramSvgHost
          svg={diagram.svg}
          width={natural.width * scale}
          height={natural.height * scale}
          style={{ margin: "auto" }}
        />
      </div>
    </ModalSurface>
  );
}

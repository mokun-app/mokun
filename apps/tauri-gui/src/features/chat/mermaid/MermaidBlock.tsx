/**
 * Mermaid fence in a chat answer. Rendering state lives here (pending, failed,
 * ready); a ready diagram gets its frame, toolbar and viewer in `DiagramFrame`.
 * A failed render shows the source with one muted line, never a blank or an
 * exception.
 */

import type { JSX } from "react";
import { useState } from "react";
import { showToast } from "../../../application/toast-store.js";
import { useTransientFlag } from "../../../ui/primitives/use-transient-flag.js";
import { useElementWidth } from "../../../ui/primitives/use-element-width.js";
import {
  paletteFor,
  radii,
  withAlpha,
  type ThemeMode,
  sizeStyle
} from "../../../ui/theme/tokens.js";
import { uiText } from "../../../i18n/ui-text.js";
import { MarkdownCodeBlock } from "../MarkdownCodeBlock.js";
import { DiagramCanvas } from "./DiagramCanvas.js";
import { DiagramToolbar, type DiagramExportFormat, type DiagramView } from "./DiagramToolbar.js";
import { DiagramViewer } from "./DiagramViewer.js";
import { exportDiagramPng, exportDiagramSvg } from "./diagram-export.js";
import type { RenderedDiagram } from "./diagram-renderer.js";
import { useChatViewportHeight, useCoarsePointer, useDiagram } from "./use-diagram.js";
import { trimEnds } from "../../../domain/char-trim.js";

const MARGIN = "8px 0";

export interface MermaidBlockProps {
  mode: ThemeMode;
  code: string;
}

export function MermaidBlock({ mode, code }: MermaidBlockProps): JSX.Element {
  const palette = paletteFor(mode);
  const state = useDiagram(code, mode);
  if (state.status === "ready") {
    return <DiagramFrame mode={mode} code={code} diagram={state.diagram} />;
  }
  if (state.status === "failed") {
    return (
      <div data-diagram-state="failed" style={{ margin: MARGIN }}>
        <MarkdownCodeBlock language="mermaid" kind="diagram" source={code}>
          {code}
        </MarkdownCodeBlock>
        <p style={{ margin: "6px 2px 0", ...sizeStyle("caption"), color: palette.inkMuted }}>
          {uiText("chat.diagram.failed")}
        </p>
      </div>
    );
  }
  return (
    <div
      data-diagram-state="pending"
      aria-busy="true"
      style={{
        margin: MARGIN,
        height: 48,
        boxSizing: "border-box",
        borderRadius: radii.control,
        border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`,
        background: palette.panelBackground
      }}
    />
  );
}

interface DiagramFrameProps {
  mode: ThemeMode;
  code: string;
  diagram: RenderedDiagram;
}

function DiagramFrame({ mode, code, diagram }: DiagramFrameProps): JSX.Element {
  const palette = paletteFor(mode);
  const [view, setView] = useState<DiagramView>("diagram");
  const [expanded, setExpanded] = useState(false);
  const [viewerOpen, setViewerOpen] = useState(false);
  const [engaged, setEngaged] = useState(false);
  const [copied, flashCopied] = useTransientFlag();
  const coarse = useCoarsePointer();
  const [frameRef, frameWidth] = useElementWidth<HTMLDivElement>();
  const chatHeight = useChatViewportHeight(frameRef);

  const copy = (): void => {
    void navigator.clipboard?.writeText(trimEnds(code, "\n")).catch(() => undefined);
    flashCopied();
  };
  const exportFailed = (): void =>
    showToast(uiText("chat.diagram.exportFailed"), { isError: true });
  const exportAs = (format: DiagramExportFormat): void => {
    const run =
      format === "svg"
        ? exportDiagramSvg(diagram)
        : exportDiagramPng(diagram, palette.panelBackground);
    run.then((outcome) => outcome === "unavailable" && exportFailed(), exportFailed);
  };

  return (
    <div
      ref={frameRef}
      data-diagram="mermaid"
      onMouseEnter={() => setEngaged(true)}
      onMouseLeave={() => setEngaged(false)}
      onFocus={() => setEngaged(true)}
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setEngaged(false);
      }}
      style={{
        position: "relative",
        margin: MARGIN,
        // The code view is a code block with its own surface and border.
        ...(view === "diagram"
          ? {
              overflow: "hidden",
              background: palette.panelBackground,
              border: `1px solid ${withAlpha(palette.borderSoft, 0.9)}`,
              borderRadius: radii.control
            }
          : {})
      }}
    >
      {view === "diagram" ? (
        <DiagramCanvas
          mode={mode}
          diagram={diagram}
          frameWidth={frameWidth}
          chatHeight={chatHeight}
          expanded={expanded}
          onToggleExpanded={() => setExpanded((value) => !value)}
        />
      ) : (
        <MarkdownCodeBlock language="mermaid" kind="diagram" source={code}>
          {code}
        </MarkdownCodeBlock>
      )}
      <DiagramToolbar
        mode={mode}
        visible={engaged || coarse}
        view={view}
        copied={copied}
        // Clears the code block's own copy chip.
        endInset={view === "code" ? 44 : 6}
        onView={setView}
        onCopy={copy}
        onExport={exportAs}
        onOpenViewer={() => setViewerOpen(true)}
      />
      {viewerOpen ? (
        <DiagramViewer mode={mode} diagram={diagram} onClose={() => setViewerOpen(false)} />
      ) : null}
    </div>
  );
}

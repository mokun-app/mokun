/**
 * Canvas body for a pinned file other than an HTML page or image, by
 * `canvasRendererFor` — Swift `ChatCanvasRendererViews.swift`. Markdown
 * renders with the transcript renderer (Source switch beside it), code and
 * text read-only in the editor's CodeMirror, PDFs and Office files as the
 * runtime's page images, loaded window by window. Every body re-reads its file
 * when `revision` changes (listing mtime + Reload). One module per body:
 * `CanvasTextBody`, `CanvasPages`, `CanvasTable`, `CanvasChanges`,
 * `CanvasMedia`.
 */

import type { JSX } from "react";
import type { CanvasRenderer } from "../../domain/canvas-renderer.js";
import { lazyPane } from "../../ui/primitives/lazy-pane.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import type { ArtifactPreviewLoader } from "../inspector/ArtifactPreview.js";
import { uiText } from "../../i18n/ui-text.js";
import { CanvasPages, type RenderDocumentPages } from "./CanvasPages.js";
import { CanvasTable, type ReadTablePreview } from "./CanvasTable.js";

// Text bodies carry the read-only CodeMirror engine; it loads with the first one.
const CanvasTextFile = lazyPane(async () => (await import("./CanvasTextBody.js")).CanvasTextFile);

export type CanvasFileRenderer = Extract<
  CanvasRenderer,
  "markdown" | "source" | "pdf" | "office" | "table"
>;

export function CanvasFileBody({
  mode,
  sessionId,
  relativePath,
  renderer,
  revision,
  loader,
  renderPages,
  readTable
}: {
  mode: ThemeMode;
  sessionId: string | null;
  relativePath: string;
  renderer: CanvasFileRenderer;
  revision: number;
  loader: ArtifactPreviewLoader | null;
  renderPages: RenderDocumentPages | null;
  readTable: ReadTablePreview | null;
}): JSX.Element {
  if (renderer === "table") {
    return readTable ? (
      <CanvasTable mode={mode} path={relativePath} read={readTable} revision={revision} />
    ) : (
      <EmptyState
        mode={mode}
        glyph="table"
        title={uiText("chat.canvas.previewUnavailable")}
        text={uiText("chat.canvas.tablesNeedRuntime")}
      />
    );
  }
  if (renderer === "pdf" || renderer === "office") {
    return renderPages ? (
      <CanvasPages mode={mode} path={relativePath} render={renderPages} revision={revision} />
    ) : (
      <EmptyState
        mode={mode}
        glyph="file"
        title={uiText("chat.canvas.previewUnavailable")}
        text={uiText("chat.canvas.pagesNeedRuntime")}
      />
    );
  }
  return (
    <CanvasTextFile
      mode={mode}
      sessionId={sessionId}
      relativePath={relativePath}
      revision={revision}
      loader={loader}
      markdown={renderer === "markdown"}
    />
  );
}

/**
 * Canvas body for a pinned file other than an HTML page or image, by
 * `canvasRendererFor` — Swift `ChatCanvasRendererViews.swift`. Markdown
 * renders with the transcript renderer (Source switch beside it), code and
 * text read-only in the editor's CodeMirror, PDFs and Office files as the
 * runtime's page images, loaded window by window. Every body re-reads its file
 * when `revision` changes (listing mtime + Reload). One module per body:
 * `CanvasTextBody`, `CanvasPages`, `CanvasTable`, `CanvasNotebook`,
 * `CanvasChanges`, `CanvasMedia`.
 */

import type { JSX } from "react";
import type { CanvasRenderer } from "../../domain/canvas-renderer.js";
import { lazyPane } from "../../ui/primitives/lazy-pane.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import type { ArtifactPreviewLoader } from "../inspector/ArtifactPreview.js";
import { uiText } from "../../i18n/ui-text.js";
import type { ReadMediaTranscript } from "./CanvasMedia.js";
import { CanvasNotebook, type ReadNotebookPreview } from "./CanvasNotebook.js";
import { CanvasPages, type RenderDocumentPages } from "./CanvasPages.js";
import { CanvasTable, type ReadTablePreview } from "./CanvasTable.js";

// Text bodies carry the read-only CodeMirror engine; it loads with the first one.
const CanvasTextFile = lazyPane(async () => (await import("./CanvasTextBody.js")).CanvasTextFile);

export type CanvasFileRenderer = Extract<
  CanvasRenderer,
  "markdown" | "source" | "pdf" | "office" | "table" | "notebook"
>;

/** The runtime's reading of a file; one that is absent leaves that view out. */
export interface CanvasReaders {
  pages: RenderDocumentPages;
  table: ReadTablePreview;
  notebook: ReadNotebookPreview;
  transcript: ReadMediaTranscript;
}

export function CanvasFileBody({
  mode,
  sessionId,
  relativePath,
  renderer,
  revision,
  loader,
  readers
}: {
  mode: ThemeMode;
  sessionId: string | null;
  relativePath: string;
  renderer: CanvasFileRenderer;
  revision: number;
  loader: ArtifactPreviewLoader | null;
  readers: Partial<CanvasReaders>;
}): JSX.Element {
  if (renderer === "notebook") {
    return readers.notebook ? (
      <CanvasNotebook mode={mode} path={relativePath} read={readers.notebook} revision={revision} />
    ) : (
      <EmptyState mode={mode} glyph="file" title={uiText("chat.canvas.previewUnavailable")} />
    );
  }
  if (renderer === "table") {
    return readers.table ? (
      <CanvasTable mode={mode} path={relativePath} read={readers.table} revision={revision} />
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
    return readers.pages ? (
      <CanvasPages mode={mode} path={relativePath} render={readers.pages} revision={revision} />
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

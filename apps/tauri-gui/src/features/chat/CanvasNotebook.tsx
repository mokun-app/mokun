import { useEffect, useState, type JSX } from "react";
import type { NotebookBlock, NotebookPreviewView } from "../../domain/notebook-preview.js";
import { uiText } from "../../i18n/ui-text.js";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { PageSkeleton } from "../../ui/primitives/PageSkeleton.js";
import {
  fontStacks,
  paletteFor,
  sizeStyle,
  withAlpha,
  type ThemeMode
} from "../../ui/theme/tokens.js";
import { MarkdownRenderer } from "./MarkdownRenderer.js";

export type ReadNotebookPreview = (path: string) => Promise<NotebookPreviewView>;

function NotebookRow({ mode, block }: { mode: ThemeMode; block: NotebookBlock }): JSX.Element {
  const palette = paletteFor(mode);
  if (block.kind === "markdown") return <MarkdownRenderer mode={mode} text={block.text} />;
  if (block.kind === "image") {
    // Plots are drawn for a white page, often with a clear ground.
    return (
      <img
        src={block.src}
        alt={uiText("chat.canvas.notebookImage")}
        style={{ display: "block", maxWidth: "100%", background: "#ffffff" }}
      />
    );
  }
  return (
    <pre
      style={{
        margin: 0,
        paddingInlineStart: 12,
        borderInlineStart: `2px solid ${withAlpha(palette.inkMuted, 0.35)}`,
        whiteSpace: "pre-wrap",
        overflowWrap: "anywhere",
        fontFamily: fontStacks.mono,
        ...sizeStyle("caption"),
        color: block.kind === "error" ? palette.danger : palette.inkSecondary
      }}
    >
      {block.text}
    </pre>
  );
}

/** A Jupyter notebook: its cells, printed output, errors and pictures, read-only. */
export function CanvasNotebook({
  mode,
  path,
  read,
  revision
}: {
  mode: ThemeMode;
  path: string;
  read: ReadNotebookPreview;
  revision: number;
}): JSX.Element {
  const [view, setView] = useState<NotebookPreviewView | null>(null);
  useEffect(() => {
    let cancelled = false;
    void read(path).then((next) => {
      if (!cancelled) setView(next);
    });
    return () => {
      cancelled = true;
    };
  }, [path, read, revision]);
  if (view === null)
    return <PageSkeleton mode={mode} caption={uiText("chat.canvas.readingNotebook")} />;
  if (view.kind === "error") {
    return (
      <EmptyState
        mode={mode}
        glyph="file-text"
        title={uiText("chat.canvas.noPreview")}
        text={view.message}
      />
    );
  }
  return (
    <div style={{ flex: 1, minHeight: 0, overflow: "auto", padding: "20px 24px 32px" }}>
      <div style={{ maxWidth: 760, margin: "0 auto", display: "grid", gap: 12 }}>
        {view.blocks.map((block, index) => (
          <NotebookRow key={index} mode={mode} block={block} />
        ))}
      </div>
    </div>
  );
}

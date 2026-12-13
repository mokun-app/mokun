/**
 * Text-backed Canvas bodies: Markdown rendered, and code / text read-only in
 * the editor's CodeMirror (the header's Source switch shows any page's text).
 */

import { useEffect, useRef, useState, type JSX } from "react";
import { EmptyState } from "../../ui/primitives/EmptyState.js";
import { PageSkeleton } from "../../ui/primitives/PageSkeleton.js";
import type { ThemeMode } from "../../ui/theme/tokens.js";
import { codeMirrorEngine, type EditorHandle } from "../editor/editor-adapter.js";
import { MarkdownPreview } from "../editor/EditorPreviews.js";
import type { ArtifactPreviewLoader } from "../inspector/ArtifactPreview.js";
import { uiText } from "../../i18n/ui-text.js";
import { unknownErrorMessage } from "../../domain/unknown-error.js";

type TextState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; text: string };

const LOADING: TextState = { status: "loading" };

/**
 * Text of a chat file through the native scoped bridge (the Canvas's bytes
 * path). A state belongs to the file it was read for: another file shows
 * `loading` until its own text arrives, while a reload of the same file
 * (`revision`) keeps the current text on screen.
 */
export function usePreviewText(
  loader: ArtifactPreviewLoader | null,
  sessionId: string | null,
  relativePath: string,
  revision: number
): TextState {
  const file = JSON.stringify([sessionId, relativePath]);
  const [held, setHeld] = useState<{ file: string; state: TextState }>({
    file,
    state: LOADING
  });
  useEffect(() => {
    const settle = (state: TextState): void => setHeld({ file, state });
    if (!loader || !sessionId) {
      settle({ status: "error", message: uiText("chat.canvas.previewDesktopOnly") });
      return;
    }
    let cancelled = false;
    let previewId: string | null = null;
    void (async () => {
      try {
        const handle = await loader.prepare(sessionId, relativePath);
        previewId = handle.previewId;
        const payload = await loader.read(handle);
        if (cancelled) return;
        settle({ status: "ready", text: new TextDecoder().decode(payload.bytes) });
      } catch (error) {
        if (!cancelled) {
          settle({
            status: "error",
            message: unknownErrorMessage(error, uiText("chat.canvas.previewFailed"))
          });
        }
      } finally {
        if (previewId) void loader.close(previewId);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loader, sessionId, relativePath, revision, file]);
  return held.file === file ? held.state : LOADING;
}

/** Read-only code / text in the editor's CodeMirror (highlighting, folding, find). */
export function ReadOnlySourceView({
  mode,
  fileName,
  text
}: {
  mode: ThemeMode;
  fileName: string;
  text: string;
}): JSX.Element {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const handleRef = useRef<EditorHandle | null>(null);
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const handle = codeMirrorEngine.create(container, {
      mode,
      readOnly: true,
      wordWrap: false,
      onDocChange: () => {},
      onCursorChange: () => {},
      onSave: () => {}
    });
    handleRef.current = handle;
    return () => {
      handleRef.current = null;
      handle.destroy();
    };
    // Mounted once; theme and text are pushed below.
  }, []);
  useEffect(() => handleRef.current?.setMode(mode), [mode]);
  useEffect(() => {
    const handle = handleRef.current;
    if (!handle) return;
    if (handle.hasDocument(fileName)) {
      handle.replaceContent(fileName, text, { markClean: true });
    } else {
      handle.showDocument(fileName, () => ({
        text,
        fileName,
        eol: "\n",
        indent: { kind: "spaces", size: 2 }
      }));
    }
  }, [fileName, text]);
  return (
    <div
      ref={containerRef}
      aria-label={uiText("chat.canvas.source")}
      data-canvas-source=""
      style={{ flex: 1, minHeight: 0, overflow: "hidden", display: "flex" }}
    />
  );
}

function MarkdownBody({ mode, text }: { mode: ThemeMode; text: string }): JSX.Element {
  return (
    <div style={{ flex: 1, minHeight: 0 }}>
      <MarkdownPreview mode={mode} text={text} />
    </div>
  );
}

export function CanvasTextFile({
  mode,
  sessionId,
  relativePath,
  revision,
  loader,
  markdown
}: {
  mode: ThemeMode;
  sessionId: string | null;
  relativePath: string;
  revision: number;
  loader: ArtifactPreviewLoader | null;
  markdown: boolean;
}): JSX.Element {
  const state = usePreviewText(loader, sessionId, relativePath, revision);
  if (state.status === "loading") {
    return <PageSkeleton mode={mode} caption={uiText("chat.common.loading")} />;
  }
  if (state.status === "error") {
    return (
      <EmptyState
        mode={mode}
        glyph="warning"
        title={uiText("chat.canvas.previewFailed")}
        text={state.message}
      />
    );
  }
  return markdown ? (
    <MarkdownBody mode={mode} text={state.text} />
  ) : (
    <ReadOnlySourceView mode={mode} fileName={relativePath} text={state.text} />
  );
}

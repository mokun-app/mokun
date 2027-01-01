/** What the active tab shows beside or instead of its code: the kind, the chosen view, the live text. */

import { useEffect, useState, type MutableRefObject, type ReactNode } from "react";
import type { EditorHandle } from "./editor-adapter.js";
import { filePresentation, supportsPreview, type FilePresentation } from "./editor-file-kind.js";
import type { EditorTab, EditorViewMode } from "./editor-tabs.js";

/** @provenance design Lets typing settle before the preview renders again. */
const PREVIEW_DELAY_MS = 120;

/** The Canvas viewer of a table, notebook, PDF, Office or media file; `revision` moves with the file. */
export type RenderFile = (absolutePath: string, revision: number) => ReactNode;

export interface EditorPreview {
  presentation: FilePresentation;
  previewable: boolean;
  view: EditorViewMode;
  previewText: string;
  fileView: ReactNode;
}

export function useEditorPreview(input: {
  active: EditorTab | undefined;
  /** The active file on disk. */
  absolutePath: string | null;
  handle: MutableRefObject<EditorHandle | null>;
  docVersion: number;
  renderFile: RenderFile | undefined;
}): EditorPreview {
  const { active, absolutePath, handle, docVersion, renderFile } = input;
  const path = active?.path ?? null;
  const contentKind = active?.content.kind;
  const presentation = path ? filePresentation(path) : "text";
  const fileView =
    active && absolutePath && presentation === "rendered"
      ? renderFile?.(absolutePath, active.modifiedAtMs)
      : undefined;
  const previewable =
    contentKind === "text" &&
    (presentation === "rendered" ? Boolean(fileView) : supportsPreview(presentation));
  const view = previewable ? (active?.view ?? "code") : "code";
  const [previewText, setPreviewText] = useState("");
  useEffect(() => {
    if (!previewable || view === "code" || !path || presentation === "rendered") return;
    const timer = window.setTimeout(
      () => setPreviewText(handle.current?.getContent(path) ?? ""),
      PREVIEW_DELAY_MS
    );
    return () => window.clearTimeout(timer);
  }, [previewable, presentation, view, path, docVersion, contentKind, handle]);
  return { presentation, previewable, view, previewText, fileView };
}

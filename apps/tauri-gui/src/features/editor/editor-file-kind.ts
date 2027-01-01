/**
 * How the editor presents a path: text (optionally with a Markdown / SVG
 * live preview), an image preview, a Canvas viewer
 * (tables, notebooks, PDF, Office, media), or an informative placeholder for files
 * the runtime refuses as text (binary / over the cap). Image classes reuse
 * the artifact-kind owner; only browser-renderable formats get a preview.
 */

import { artifactKindOf } from "../../domain/artifact-kind.js";
import { canvasRendererFor } from "../../domain/canvas-renderer.js";
import { extensionOf } from "../../domain/workspace-path.js";
import type { ReadRefusal } from "./editor-file-io.js";
import type { EditorTab, EditorViewMode } from "./editor-tabs.js";

export type FilePresentation = "markdown" | "svg" | "image" | "rendered" | "text";

/** Canvas renderers that show a file beside or instead of its text. */
const RENDERED = new Set(["pdf", "office", "table", "notebook", "audio", "video"]);

/** Formats WebView2 / WebKitGTK render in `<img>` (HEIC/TIFF/RAW do not). */
const RENDERABLE_IMAGES = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "avif"]);

export function filePresentation(path: string): FilePresentation {
  const ext = extensionOf(path);
  if (ext === "svg") return "svg";
  if (ext === "md" || ext === "markdown" || ext === "mdx") return "markdown";
  if (artifactKindOf(path) === "image" && RENDERABLE_IMAGES.has(ext)) return "image";
  return RENDERED.has(canvasRendererFor(path) ?? "") ? "rendered" : "text";
}

/** Initial view: SVG, tables and notebooks open rendered; Markdown opens as source like VS Code. */
export function defaultViewMode(presentation: FilePresentation): EditorViewMode {
  return presentation === "svg" || presentation === "rendered" ? "preview" : "code";
}

export function supportsPreview(presentation: FilePresentation): boolean {
  return presentation !== "image" && presentation !== "text";
}

export type ReadFailureKind = "too-large" | "binary" | "missing" | "error";

/**
 * Runtime read refusals (`workspace-files.ts`): `reason` names a missing or a binary file; the
 * English texts stand in for a runtime that sends none. "File too large (…)" carries `sizeBytes`.
 * Anything else is a plain error.
 */
export function classifyReadFailure(refusal: {
  error: string;
  reason?: string;
  sizeBytes?: number;
}): ReadFailureKind {
  const { error, reason, sizeBytes } = refusal;
  if (reason === "file_not_found") return "missing";
  if (reason === "not_text_file") return "binary";
  if (/^File not found\b/i.test(error)) return "missing";
  if (/too large/i.test(error)) return "too-large";
  if (/not a text file/i.test(error) || (sizeBytes !== undefined && /binary/i.test(error))) {
    return "binary";
  }
  return "error";
}

/** What a tab shows when its file was not read as text or picture. */
export function refusedTab(result: ReadRefusal): Pick<EditorTab, "content" | "modifiedAtMs"> {
  const kind = classifyReadFailure(result);
  return {
    content:
      kind === "too-large" || kind === "binary"
        ? { kind, sizeBytes: result.sizeBytes ?? null }
        : { kind: "error", message: result.error },
    modifiedAtMs: result.modifiedAtMs ?? 0
  };
}

export function imageDataUrl(base64: string, mimeType: string): string {
  return `data:${mimeType};base64,${base64}`;
}

/** Live SVG preview from the buffer (sandboxed as an `<img>`: no scripts run). */
export function svgDataUrl(source: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`;
}

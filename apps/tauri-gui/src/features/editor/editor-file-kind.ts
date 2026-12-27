/**
 * How the editor presents a path: text (optionally with a Markdown / SVG
 * live preview), an image preview, or an informative placeholder for files
 * the runtime refuses as text (binary / over the cap). Image classes reuse
 * the artifact-kind owner; only browser-renderable formats get a preview.
 */

import { artifactKindOf } from "../../domain/artifact-kind.js";
import { extensionOf } from "../../domain/workspace-path.js";
import type { EditorViewMode } from "./editor-tabs.js";

export type FilePresentation = "markdown" | "svg" | "image" | "text";

/** Formats WebView2 / WebKitGTK render in `<img>` (HEIC/TIFF/RAW do not). */
const RENDERABLE_IMAGES = new Set(["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "avif"]);

export function filePresentation(path: string): FilePresentation {
  const ext = extensionOf(path);
  if (ext === "svg") return "svg";
  if (ext === "md" || ext === "markdown" || ext === "mdx") return "markdown";
  if (artifactKindOf(path) === "image" && RENDERABLE_IMAGES.has(ext)) return "image";
  return "text";
}

/** Initial view: SVG opens rendered; Markdown opens as source like VS Code. */
export function defaultViewMode(presentation: FilePresentation): EditorViewMode {
  return presentation === "svg" ? "preview" : "code";
}

export function supportsPreview(presentation: FilePresentation): boolean {
  return presentation === "markdown" || presentation === "svg";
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

export function imageDataUrl(base64: string, mimeType: string): string {
  return `data:${mimeType};base64,${base64}`;
}

/** Live SVG preview from the buffer (sandboxed as an `<img>`: no scripts run). */
export function svgDataUrl(source: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(source)}`;
}

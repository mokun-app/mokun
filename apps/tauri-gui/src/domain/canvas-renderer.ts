/**
 * Which renderer the chat Canvas uses for a file — Swift `CanvasRenderer`.
 * Every way into the Canvas asks this one table (created-file cards, the
 * overview, the detail button); both clients are pinned by
 * `contracts/canvas-renderers.json`. A file without a renderer is only shown
 * in its folder.
 */

import { artifactKindOf } from "./artifact-kind.js";

export type CanvasRenderer =
  | "html"
  | "markdown"
  | "image"
  | "pdf"
  | "office"
  | "table"
  | "notebook"
  | "audio"
  | "video"
  | "source";

/** Renderers chosen by extension; other text / code files read as `source`. */
export const CANVAS_RENDERER_EXTENSIONS: Readonly<
  Record<Exclude<CanvasRenderer, "source">, readonly string[]>
> = {
  html: ["html", "htm", "xhtml"],
  markdown: ["md", "markdown"],
  image: ["png", "jpg", "jpeg", "gif", "webp", "bmp", "ico", "avif", "svg"],
  pdf: ["pdf"],
  // The runtime's paged renderer (`OFFICE_RENDER_EXTENSIONS`); spreadsheets read as tables.
  office: ["docx", "docm", "doc", "rtf", "odt", "pptx", "pptm", "ppt", "odp", "xlsm"],
  // The document plane's tables (`readTablePreview`).
  table: ["csv", "tsv", "xlsx", "xls", "ods"],
  // Cells and outputs as the runtime reads them (`readNotebookPreview`).
  notebook: ["ipynb"],
  // What both clients play (AVKit on the Mac, the webviews here).
  audio: ["mp3", "m4a", "aac", "wav", "flac"],
  video: ["mp4", "m4v", "mov"]
};

export const CANVAS_SOURCE_EXTRAS: readonly string[] = ["json", "jsonl", "ndjson", "xml"];

const BY_EXTENSION = new Map<string, CanvasRenderer>(
  Object.entries(CANVAS_RENDERER_EXTENSIONS).flatMap(([renderer, extensions]) =>
    extensions.map((ext) => [ext, renderer as CanvasRenderer] as const)
  )
);

function extensionOf(path: string): string {
  const tail = path.split(/[\\/]/).pop() ?? path;
  const lastDot = tail.lastIndexOf(".");
  return lastDot <= 0 ? "" : tail.slice(lastDot + 1).toLowerCase();
}

export function canvasRendererFor(path: string): CanvasRenderer | null {
  const ext = extensionOf(path);
  if (!ext) return null;
  const byExtension = BY_EXTENSION.get(ext);
  if (byExtension) return byExtension;
  if (CANVAS_SOURCE_EXTRAS.includes(ext)) return "source";
  const kind = artifactKindOf(path);
  return kind === "text" || kind === "code" ? "source" : null;
}

export function canOpenInCanvas(path: string): boolean {
  return canvasRendererFor(path) !== null;
}

/** The contract's `systemOpen` (Swift `FileLinkOpenPolicy.systemExtensions`). */
export const SYSTEM_OPEN: readonly string[] = [
  ..."png jpg jpeg gif webp heic heif tif tiff bmp ico".split(" "),
  ..."pdf txt md markdown rtf csv tsv json".split(" "),
  ..."doc docx xls xlsx ppt pptx odt ods odp pages numbers key".split(" "),
  ..."mp3 m4a wav aac flac aiff ogg mp4 mov m4v webm".split(" ")
];

export function isWebPage(path: string): boolean {
  return CANVAS_RENDERER_EXTENSIONS.html.includes(extensionOf(path));
}

/**
 * Whether "open" on a generated file leaves the app (the browser for a web page,
 * the default program for a document) rather than only showing its folder.
 */
export function canOpenOutsideApp(path: string): boolean {
  return isWebPage(path) || SYSTEM_OPEN.includes(extensionOf(path));
}

/** Pages and markup the Canvas can also show as their source text. */
export function canvasOffersSource(path: string): boolean {
  const renderer = canvasRendererFor(path);
  return renderer === "html" || renderer === "markdown" || extensionOf(path) === "svg";
}

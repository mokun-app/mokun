/**
 * The whiteboard FILE: the static board (reads without JavaScript), the spec
 * as embedded JSON, and — when a bundle is given — the editor itself, so the
 * file opens as a working board in any browser. The runtime writes it on every
 * save; the standalone editor rewrites it when it autosaves into the file.
 * Browser-safe (no node imports): both sides build the same document.
 */

import { renderWhiteboardHtml } from "./whiteboard-render.js";
import { normalizeWhiteboardSpec, type WhiteboardSpec } from "./whiteboard-spec.js";

export const WHITEBOARD_DATA_ID = "mokun-whiteboard-data";
export const WHITEBOARD_EDITOR_ID = "mokun-whiteboard-editor";

export interface WhiteboardDocumentData {
  v: 1;
  /**
   * Stable id of this board across copies (local autosave key). Absent in
   * files written without one: the reader derives a per-file key, never a
   * shared default (two such files would restore each other's edits).
   */
  boardId?: string;
  /** Absent when the file did not record it — never a made-up epoch. */
  savedAt?: string;
  /** Host mode: the spec-file revision the editor starts from. */
  revision?: string;
  spec: WhiteboardSpec;
}

/** JSON safe inside <script>: no `</script`, no `<!--`, no line separators. */
function scriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

/** JS source safe inside <script>. */
export function scriptSafe(source: string): string {
  return source.replace(/<\/script/gi, "<\\/script").replace(/<!--/g, "<\\!--");
}

export function buildWhiteboardDocument(
  spec: WhiteboardSpec,
  options: {
    boardId: string;
    savedAt?: string;
    bundle?: string;
    hostMode?: boolean;
    revision?: string;
  }
): string {
  const data: WhiteboardDocumentData = {
    v: 1,
    boardId: options.boardId,
    savedAt: options.savedAt ?? new Date().toISOString(),
    ...(options.revision ? { revision: options.revision } : {}),
    spec
  };
  const head =
    `<meta name="generator" content="Mokun whiteboard">\n` +
    `<script type="application/json" id="${WHITEBOARD_DATA_ID}">${scriptJson(data)}</script>`;
  const bodyEnd = options.bundle
    ? `<script id="${WHITEBOARD_EDITOR_ID}"${options.hostMode ? ' data-host="mokun"' : ""}>${scriptSafe(options.bundle)}</script>`
    : "";
  return renderWhiteboardHtml(spec, { head, bodyEnd }).html;
}

/** Read the embedded board back out of a whiteboard file (null when absent). */
export function readWhiteboardDocument(html: string): WhiteboardDocumentData | null {
  const start = html.indexOf(`id="${WHITEBOARD_DATA_ID}"`);
  if (start < 0) return null;
  const open = html.indexOf(">", start);
  const close = html.indexOf("</script>", open);
  if (open < 0 || close < 0) return null;
  try {
    const parsed = JSON.parse(html.slice(open + 1, close)) as Partial<WhiteboardDocumentData>;
    if (!parsed || typeof parsed !== "object" || !parsed.spec) return null;
    return {
      v: 1,
      ...(typeof parsed.boardId === "string" && parsed.boardId ? { boardId: parsed.boardId } : {}),
      ...(typeof parsed.savedAt === "string" ? { savedAt: parsed.savedAt } : {}),
      ...(typeof parsed.revision === "string" ? { revision: parsed.revision } : {}),
      spec: normalizeWhiteboardSpec(parsed.spec).spec
    };
  } catch {
    return null;
  }
}

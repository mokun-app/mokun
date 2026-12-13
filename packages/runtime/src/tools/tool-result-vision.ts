/**
 * Encode workspace image attachments in tool-result text so the orchestrator
 * can inject vision blocks on the next provider turn without a manual attach.
 */

import type { ImageAttachment } from "../image/types.js";
import { noteSuppressedError } from "../utils/unknown-error.js";

export const TOOL_VISION_MARKER = "\n\n[MOKUN_TOOL_VISION:";

export interface ToolVisionRef {
  id: string;
  path: string;
  width: number;
  height: number;
}

export function isWorkspaceVisionImagePath(filePath: string): boolean {
  // Native vision types + camera/legacy formats ImageIngestionService converts.
  return /\.(?:png|jpe?g|webp|heic|heif|avif|bmp|gif|tiff?)$/i.test(filePath.trim());
}

export function appendToolVisionMarker(text: string, attachments: ImageAttachment[]): string {
  if (attachments.length === 0) return text;
  const refs: ToolVisionRef[] = attachments.map((a) => ({
    id: a.id,
    path: a.originalPath,
    width: a.width,
    height: a.height
  }));
  return `${text}${TOOL_VISION_MARKER}${JSON.stringify(refs)}]`;
}

/** What an image-producing tool needs: where to attach, and whether the live model can look. */
export interface ToolImageDeps {
  sessionId?: string;
  attachImageFromPath?: (sessionId: string, sourcePath: string) => Promise<ImageAttachment>;
  visionAvailable?: false;
}

/**
 * The turn's own answer to "can the model see images" rides on its live
 * surface (the same value the injection plane applies); a tool with no live
 * turn behind it attaches and lets that plane decide.
 */
export function toolImageDeps(
  deps: {
    attachImageFromPath?: ToolImageDeps["attachImageFromPath"];
    getWarmTurnSurface?: () => { imagesAccepted?: boolean | undefined } | undefined;
  },
  sessionId: string | undefined
): ToolImageDeps {
  return {
    ...(sessionId ? { sessionId } : {}),
    ...(deps.attachImageFromPath ? { attachImageFromPath: deps.attachImageFromPath } : {}),
    ...(deps.getWarmTurnSurface?.()?.imagesAccepted === false
      ? { visionAvailable: false as const }
      : {})
  };
}

/** Index of the bracket closing the JSON value that opens at `open`, or -1. */
function jsonValueEnd(content: string, open: number): number {
  let depth = 0;
  let inString = false;
  for (let i = open; i < content.length; i += 1) {
    const ch = content[i];
    if (inString) {
      if (ch === "\\") i += 1;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === "[" || ch === "{") depth += 1;
    else if ((ch === "]" || ch === "}") && --depth === 0) return i;
  }
  return -1;
}

/**
 * Every marker in a result is parsed and removed, wherever it sits: a
 * multi-file read carries one marker per image section. Refs are merged in
 * order; a marker that is not well-formed stays in the text untouched.
 */
export function parseToolVisionMarker(content: string): {
  text: string;
  refs: ToolVisionRef[];
} {
  const refs: ToolVisionRef[] = [];
  let text = "";
  let cursor = 0;
  let from = 0;
  let found = false;
  for (;;) {
    const idx = content.indexOf(TOOL_VISION_MARKER, from);
    if (idx < 0) break;
    const open = idx + TOOL_VISION_MARKER.length;
    from = open;
    const end = jsonValueEnd(content, open);
    if (end < 0 || content[end + 1] !== "]") continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(content.slice(open, end + 1));
    } catch (error) {
      noteSuppressedError("tool-result-vision.parseToolVisionMarker", error, "probe");
      continue;
    }
    found = true;
    text += content.slice(cursor, idx);
    cursor = from = end + 2;
    if (!Array.isArray(parsed)) continue;
    for (const row of parsed as ToolVisionRef[]) {
      if (row && typeof row.id === "string" && typeof row.path === "string") refs.push(row);
    }
  }
  if (!found) return { text: content, refs: [] };
  return { text: (text + content.slice(cursor)).trimEnd(), refs };
}

export function stripToolVisionMarker(content: string): string {
  return parseToolVisionMarker(content).text;
}

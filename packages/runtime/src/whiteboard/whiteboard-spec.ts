/**
 * Whiteboard spec normalizer.
 *
 * The spec is the single source of truth for a canvas-editable board:
 * position, size, color, shapes, stickies, images, strokes, connectors, and
 * comments are fields here; the renderer (`whiteboard-render.ts`) is the only
 * emitter. The model never authors `data-mokun-*` or `style` — anything
 * outside these shapes is an ignored key, not a style instruction.
 * Frames, connectors and annotations normalize in their own modules
 * (`whiteboard-spec-{frames,connectors,annotations}.ts`); this one reads the
 * input and assembles the spec.
 * Browser-safe: the editor core bundles this module.
 */

import { readLook } from "./whiteboard-design.js";
import { coerceWhiteboardInput } from "./whiteboard-input-coerce.js";
import {
  ignoredConnectorKeyNotes,
  ignoredSpecKeyNotes,
  unreadColorNote
} from "./whiteboard-input-notes.js";
import { boardRefResolver } from "./whiteboard-refs.js";
import { flowFrames } from "./whiteboard-flow-layout.js";
import {
  normalizeComments,
  normalizeReactions,
  normalizeTweaks,
  normalizeVotes
} from "./whiteboard-spec-annotations.js";
import { normalizeConnectors } from "./whiteboard-spec-connectors.js";
import {
  claimElementIds,
  normalizeFrames,
  normalizeFreeElements
} from "./whiteboard-spec-frames.js";
import { WHITEBOARD_LIMITS, type WhiteboardSpec } from "./whiteboard-spec-types.js";
import {
  isWhiteboardColor,
  normalizeWhiteboardColor,
  WHITEBOARD_DEFAULT_BOARD_COLOR
} from "./whiteboard-colors.js";

import { truncate } from "../utils/text-utils.js";
import {
  commentCuts,
  connectorCuts,
  connectorName,
  cutNotes,
  titleCuts
} from "./whiteboard-field-cuts.js";
import { isRecord } from "../utils/unknown-record.js";
export * from "./whiteboard-spec-types.js";
export {
  elementWords,
  hasMadeUpId,
  normalizeElement,
  uniqueElementId,
  type ElementPlacement
} from "./whiteboard-spec-elements.js";
export { normalizeBox } from "./whiteboard-spec-values.js";

function normalizeBoard(value: unknown, dropped: string[]): WhiteboardSpec["board"] {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  if (typeof raw.color === "string" && raw.color.trim() && !isWhiteboardColor(raw.color)) {
    dropped.push(unreadColorNote("board", raw.color));
  }
  return {
    color: normalizeWhiteboardColor(raw.color, WHITEBOARD_DEFAULT_BOARD_COLOR),
    ...readLook(raw)
  };
}

export interface NormalizedWhiteboardSpec {
  spec: WhiteboardSpec;
  /** Human-readable list of what the normalizer dropped (returned to the model). */
  dropped: string[];
  /**
   * Items that are NOT on the board — elements that could not be read,
   * connectors that could not attach — with where they were and the form
   * that works (model errors).
   */
  rejected: string[];
}

/**
 * Parse a loose whiteboard spec (object or JSON string) into the canonical
 * shape: clamped boxes, assigned ids, stacked default frames, illegal colors
 * and `javascript:` hrefs dropped.
 */
export function normalizeWhiteboardSpec(input: unknown): NormalizedWhiteboardSpec {
  const dropped: string[] = [];
  const rejected: string[] = [];
  const sent = parseSpecInput(input, dropped);
  dropped.push(...ignoredSpecKeyNotes(sent));
  const raw = coerceWhiteboardInput(sent);
  if (Array.isArray(raw.connectors)) dropped.push(...ignoredConnectorKeyNotes(raw.connectors));
  const board = normalizeBoard(raw.board, dropped);
  const { frames, unplacedFrameIds } = normalizeFrames(raw, board.color, dropped, rejected);
  const tweaks = normalizeTweaks(raw.tweaks, dropped);
  const freeElements = normalizeFreeElements(raw.elements, board.color, dropped, rejected);
  const ids = new Set<string>(frames.map((frame) => frame.id));
  for (const frame of frames) claimElementIds(frame.elements, ids, dropped);
  claimElementIds(freeElements, ids, dropped);
  flowFrames(
    frames,
    (frame) => unplacedFrameIds.has(frame.id),
    freeElements.flatMap((element) => (element.kind === "stroke" ? [] : [element.box]))
  );
  dropped.push(...cutNotes("board", titleCuts(raw.title)), ...annotationCutNotes(raw));
  const connectors = normalizeConnectors(
    raw.connectors,
    boardRefResolver({ frames, elements: freeElements }),
    rejected
  );
  const comments = normalizeComments(raw.comments);
  const votes = normalizeVotes(raw.votes, ids);
  const reactions = normalizeReactions(raw.reactions, ids);

  const spec: WhiteboardSpec = {
    schemaVersion: 2,
    title:
      typeof raw.title === "string" && raw.title.trim()
        ? truncate(raw.title.trim(), WHITEBOARD_LIMITS.boardTitleChars, "")
        : "Whiteboard",
    board,
    tweaks,
    frames,
    ...(freeElements.length > 0 ? { elements: freeElements } : {}),
    ...(connectors.length > 0 ? { connectors } : {}),
    ...(comments.length > 0 ? { comments } : {}),
    ...(Object.keys(votes).length > 0 ? { votes } : {}),
    ...(Object.keys(reactions).length > 0 ? { reactions } : {})
  };
  return { spec, dropped, rejected };
}

/** Connector and comment fields the limits cut. */
function annotationCutNotes(raw: Record<string, unknown>): string[] {
  const list = (value: unknown) => (Array.isArray(value) ? value.filter(isRecord) : []);
  return [
    ...list(raw.connectors).flatMap((entry) =>
      cutNotes(connectorName(entry), connectorCuts(entry))
    ),
    ...list(raw.comments).flatMap((entry) => cutNotes("comment", commentCuts(entry)))
  ];
}

/** The spec as an object: a JSON string is parsed, anything else unreadable is reported. */
function parseSpecInput(input: unknown, dropped: string[]): Record<string, unknown> {
  if (input && typeof input === "object" && !Array.isArray(input)) {
    return input as Record<string, unknown>;
  }
  if (typeof input === "string" && input.trim()) {
    try {
      const parsed = JSON.parse(input) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
      dropped.push("spec: not an object");
    } catch {
      dropped.push("spec: invalid JSON string");
    }
  } else if (input !== undefined && input !== null) {
    dropped.push("spec: not an object");
  }
  return {};
}

/** Workspace-relative path of the spec JSON beside an HTML artifact. */
export function whiteboardSpecRelPath(rel: string): string {
  const dir = rel.slice(0, rel.lastIndexOf("/"));
  const base = rel.slice(rel.lastIndexOf("/") + 1);
  return `${dir}/.mokun/specs/${base}.whiteboard.json`;
}

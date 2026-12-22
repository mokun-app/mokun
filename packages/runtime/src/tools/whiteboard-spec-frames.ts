/**
 * Whiteboard frame normalization: frames, their elements, free board items
 * and the board-wide element-id claim.
 * Browser-safe: the editor core bundles this module.
 */

import { readFont, readRadius, readShadow } from "./whiteboard-design.js";
import { ignoredFrameKeyNotes } from "./whiteboard-input-notes.js";
import { contentBottom, contentRight, expandBoxShorthand } from "./whiteboard-shorthand.js";
import {
  coerceId,
  hasMadeUpId,
  idSlug,
  normalizeBox,
  normalizeElement,
  truncateText,
  uniqueElementId
} from "./whiteboard-spec-elements.js";
import {
  WHITEBOARD_LIMITS,
  type WhiteboardBox,
  type WhiteboardElement,
  type WhiteboardFrame
} from "./whiteboard-spec-types.js";

/** Frames the model wrote, plus the ids of those that still need `flowFrames` to place them. */
export interface NormalizedFrames {
  frames: WhiteboardFrame[];
  unplacedFrameIds: Set<string>;
}

interface FrameRun {
  frames: WhiteboardFrame[];
  seenIds: Set<string>;
  unplacedIds: Set<string>;
  lastBottom: number;
}

/** Frames of a loose spec. */
export function normalizeFrames(
  raw: Record<string, unknown>,
  paper: string,
  dropped: string[],
  rejected: string[]
): NormalizedFrames {
  const rawFrames = Array.isArray(raw.frames) ? raw.frames : [];
  const run: FrameRun = {
    frames: [],
    seenIds: new Set<string>(),
    unplacedIds: new Set<string>(),
    lastBottom: 40
  };
  for (const [index, frameValue] of rawFrames.entries()) {
    if (run.frames.length >= WHITEBOARD_LIMITS.frames) {
      dropped.push(`frame ${index + 1}: over the ${WHITEBOARD_LIMITS.frames}-frame cap`);
      break;
    }
    const frame = normalizeFrame(frameValue, index, run, paper, dropped, rejected);
    if (frame) run.frames.push(frame);
  }
  return { frames: run.frames, unplacedFrameIds: run.unplacedIds };
}

/** One frame, or `undefined` when it is not an object or repeats an id. */
function normalizeFrame(
  frameValue: unknown,
  index: number,
  run: FrameRun,
  paper: string,
  dropped: string[],
  rejected: string[]
): WhiteboardFrame | undefined {
  if (!frameValue || typeof frameValue !== "object") {
    dropped.push(`frame ${index + 1}: not an object`);
    return undefined;
  }
  const rawFrame = expandBoxShorthand(frameValue as Record<string, unknown>);
  dropped.push(...ignoredFrameKeyNotes(rawFrame, index));
  // No id given: a readable one from the name (`frame_risks`), renumbered on a repeat.
  const id =
    typeof rawFrame.id === "string" && rawFrame.id.trim()
      ? coerceId(rawFrame.id, "frame")
      : uniqueElementId(
          `frame_${idSlug(typeof rawFrame.name === "string" ? rawFrame.name : "") || run.frames.length + 1}`,
          run.seenIds
        );
  if (run.seenIds.has(id)) {
    dropped.push(`frame ${index + 1}: duplicate id ${id}`);
    return undefined;
  }
  const hasBox =
    rawFrame.box !== null &&
    typeof rawFrame.box === "object" &&
    Object.keys(rawFrame.box).length > 0;
  const fallbackBox: WhiteboardBox = {
    x: 40,
    y: run.lastBottom + 40,
    width: WHITEBOARD_LIMITS.defaultFrameWidth,
    height: WHITEBOARD_LIMITS.defaultFrameHeight
  };
  const box = hasBox
    ? normalizeBox(rawFrame.box, fallbackBox)
    : // Missing box: a provisional 720×400 slot; `flowFrames` places it in
      // rows once every size is known. The editor can drag it anywhere afterwards.
      fallbackBox;
  if (!hasBox) run.unplacedIds.add(id);
  run.lastBottom = Math.max(run.lastBottom, box.y + box.height);

  const elements = normalizeFrameElements(rawFrame, id, box.width, paper, dropped, rejected);
  fitBoxToContent(box, hasBox ? (rawFrame.box as Record<string, unknown>) : {}, elements);
  run.lastBottom = Math.max(run.lastBottom, box.y + box.height);

  const notes = truncateText(rawFrame.notes, WHITEBOARD_LIMITS.notesChars);
  const tweakIds = Array.isArray(rawFrame.tweakIds)
    ? rawFrame.tweakIds.filter((t): t is string => typeof t === "string").slice(0, 24)
    : [];

  run.seenIds.add(id);
  const frameFont = readFont(rawFrame.font);
  const frameRadius = readRadius(rawFrame.radius);
  const frameShadow = readShadow(rawFrame.shadow);
  return {
    id,
    name:
      typeof rawFrame.name === "string" && rawFrame.name.trim()
        ? rawFrame.name.trim().slice(0, 120)
        : `Frame ${run.frames.length + 1}`,
    box,
    tweakIds,
    elements,
    ...(notes ? { notes } : {}),
    ...(rawFrame.hidden === true ? { hidden: true } : {}),
    ...(rawFrame.locked === true ? { locked: true } : {}),
    ...(frameFont ? { font: frameFont } : {}),
    ...(frameRadius !== undefined ? { radius: frameRadius } : {}),
    ...(frameShadow ? { shadow: frameShadow } : {})
  };
}

function normalizeFrameElements(
  rawFrame: Record<string, unknown>,
  frameId: string,
  frameWidth: number,
  paper: string,
  dropped: string[],
  rejected: string[]
): WhiteboardElement[] {
  const elements: WhiteboardElement[] = [];
  const rawElements = Array.isArray(rawFrame.elements) ? rawFrame.elements : [];
  for (const [elementIndex, elementValue] of rawElements.entries()) {
    if (elements.length >= WHITEBOARD_LIMITS.elementsPerFrame) {
      dropped.push(
        `frame "${frameId}" element ${elementIndex + 1}: over the ${WHITEBOARD_LIMITS.elementsPerFrame}-element cap`
      );
      break;
    }
    const reasons: string[] = [];
    const element = normalizeElement(elementValue, elementIndex, reasons, {
      frameWidth,
      placed: elements,
      paper
    });
    const frameLabel =
      typeof rawFrame.name === "string" && rawFrame.name.trim() ? rawFrame.name.trim() : frameId;
    const located = reasons.map((reason) =>
      reason.replace(
        /^element (\d+)/,
        (_, index: string) => `element ${index} on frame "${frameLabel}"`
      )
    );
    if (element) {
      elements.push(element);
      dropped.push(...located);
    } else {
      rejected.push(...located);
    }
  }
  return elements;
}

/** A frame without an explicit height or width grows to hold its flowed content. */
function fitBoxToContent(
  box: WhiteboardBox,
  rawBox: Record<string, unknown>,
  elements: readonly WhiteboardElement[]
): void {
  if (rawBox.height === undefined) {
    box.height = Math.min(
      WHITEBOARD_LIMITS.coordinateMax,
      Math.max(box.height, contentBottom(elements))
    );
  }
  if (rawBox.width === undefined) {
    box.width = Math.min(
      WHITEBOARD_LIMITS.coordinateMax,
      Math.max(box.width, contentRight(elements))
    );
  }
}

/** Free board items: board coordinates, no frame around them. */
export function normalizeFreeElements(
  value: unknown,
  paper: string,
  dropped: string[],
  rejected: string[]
): WhiteboardElement[] {
  const freeElements: WhiteboardElement[] = [];
  const rawFree = Array.isArray(value) ? value : [];
  for (const [elementIndex, elementValue] of rawFree.entries()) {
    if (freeElements.length >= WHITEBOARD_LIMITS.freeElements) {
      dropped.push(
        `board element ${elementIndex + 1}: over the ${WHITEBOARD_LIMITS.freeElements}-item cap`
      );
      break;
    }
    const reasons: string[] = [];
    const element = normalizeElement(elementValue, elementIndex, reasons, {
      frameWidth: WHITEBOARD_LIMITS.defaultFrameWidth,
      placed: freeElements,
      paper
    });
    const located = reasons.map((reason) => reason.replace(/^element (\d+)/, "board element $1"));
    if (element) {
      freeElements.push(element);
      dropped.push(...located);
    } else {
      rejected.push(...located);
    }
  }
  return freeElements;
}

/**
 * Item ids are unique across frames, their elements, and free items — a
 * reference (connector end, comment pin, vote) must name ONE thing. A repeated
 * element id is renumbered (`…_2`); only a repeated id the INPUT chose is
 * reported. `taken` collects what is claimed.
 */
export function claimElementIds(
  elements: WhiteboardElement[],
  taken: Set<string>,
  dropped: string[]
): void {
  for (const element of elements) {
    if (taken.has(element.id)) {
      const fresh = uniqueElementId(element.id, taken);
      if (!hasMadeUpId(element))
        dropped.push(
          `element id "${element.id}" is already used on this board — renamed to "${fresh}"`
        );
      element.id = fresh;
    }
    taken.add(element.id);
  }
}

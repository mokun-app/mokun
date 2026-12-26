/**
 * Flow layout: where an element without a position lands in its frame, how a
 * frame grows to hold its content, and how unplaced frames flow into rows.
 */

import type { WhiteboardElement, WhiteboardFrame } from "./whiteboard-spec-types.js";

export interface FlowBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

const FLOW_INSET = 24; // @provenance design
const FLOW_GAP = 14; // @provenance design

/** Lowest box edge among placed elements (strokes have no box). */
function lowestEdge(placed: ReadonlyArray<object>, start: number): number {
  return placed.reduce((lowest, element) => {
    const box = "box" in element ? (element.box as FlowBox | undefined) : undefined;
    return box ? Math.max(lowest, box.y + box.height) : lowest;
  }, start);
}

/** Next free slot under the lowest element in a frame (frame-relative). */
export function flowSlot(
  placed: ReadonlyArray<object>,
  frameWidth: number,
  size: { height: number; width?: number }
): FlowBox {
  const bottom = lowestEdge(placed, FLOW_INSET - FLOW_GAP);
  const width = size.width ?? Math.max(120, frameWidth - FLOW_INSET * 2);
  return { x: FLOW_INSET, y: bottom + FLOW_GAP, width, height: size.height };
}

/** Frame height that holds every element plus the bottom inset. */
export function contentBottom(elements: ReadonlyArray<object>): number {
  return lowestEdge(elements, 0) + FLOW_INSET;
}

/** Frame width that holds every element plus the right inset. */
export function contentRight(elements: ReadonlyArray<object>): number {
  const right = elements.reduce<number>((edge, element) => {
    const box = "box" in element ? (element.box as FlowBox | undefined) : undefined;
    return box ? Math.max(edge, box.x + box.width) : edge;
  }, 0);
  return right + FLOW_INSET;
}

// MARK: frame flow

const BOARD_INSET = 40; // @provenance design
const FRAME_GAP = 60; // @provenance design
/**
 * Frames flow left → right and wrap past this board width (three default frames).
 * @provenance design
 */
const FRAME_ROW_WIDTH = 2400;

interface FlowRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Frames placed without a position flow into rows (left → right, wrapping at
 * FRAME_ROW_WIDTH) below every placed frame and `obstacles`. Runs once their
 * final sizes are known, so a frame that grew never covers the next one. A
 * frame carries its board-space strokes when it moves.
 */
export function flowFrames(
  frames: WhiteboardFrame[],
  isAuto: (frame: WhiteboardFrame) => boolean,
  obstacles: FlowRect[] = []
): void {
  const auto = frames.filter(isAuto);
  if (auto.length === 0) return;
  const fixed = [
    ...frames.filter((frame) => !isAuto(frame)).map((frame) => frame.box),
    ...obstacles
  ];
  const floor = fixed.reduce((bottom, rect) => Math.max(bottom, rect.y + rect.height), 0);
  let x = BOARD_INSET;
  let y = floor > 0 ? floor + FRAME_GAP : BOARD_INSET;
  let rowBottom = y;
  for (const frame of auto) {
    if (x > BOARD_INSET && x + frame.box.width > BOARD_INSET + FRAME_ROW_WIDTH) {
      x = BOARD_INSET;
      y = rowBottom + FRAME_GAP;
    }
    shiftFrame(frame, x - frame.box.x, y - frame.box.y);
    x += frame.box.width + FRAME_GAP;
    rowBottom = Math.max(rowBottom, y + frame.box.height);
  }
}

/**
 * Where a frame added without a full position goes: under the lowest one.
 * True when it has neither x nor y, so `flowFrames` places it once its size
 * is final.
 */
export function placeNewFrame(
  existing: ReadonlyArray<WhiteboardFrame>,
  frame: WhiteboardFrame,
  rawBox: Record<string, unknown> | undefined
): boolean {
  const lowest = existing.reduce(
    (bottom, item) => Math.max(bottom, item.box.y + item.box.height),
    0
  );
  const y = lowest + (lowest > 0 ? 60 : 40);
  if (rawBox?.x === undefined && rawBox?.y === undefined) {
    // No position: provisionally under the lowest frame.
    frame.box = { ...frame.box, x: 40, y };
    return true;
  }
  if (rawBox?.y === undefined) frame.box = { ...frame.box, y };
  return false;
}

function shiftFrame(frame: WhiteboardFrame, dx: number, dy: number): void {
  if (dx === 0 && dy === 0) return;
  frame.box = { ...frame.box, x: frame.box.x + dx, y: frame.box.y + dy };
  // In place: an element keeps its identity (and its made-up-id mark) through the move.
  for (const element of frame.elements) {
    if (element.kind === "stroke")
      element.points = element.points.map((point) => ({ x: point.x + dx, y: point.y + dy }));
  }
}

/**
 * Frame box that also holds every non-stroke element, on every side. Items
 * placed left of / above the frame (negative frame coordinates) grow it
 * left / up: the frame's origin moves and the items shift with it, so
 * nothing moves on the board — no size alone could hold them.
 */
export function growFrameToContent(frame: {
  box: FlowBox;
  elements: ReadonlyArray<WhiteboardElement>;
}): void {
  let minX = Infinity;
  let minY = Infinity;
  for (const element of frame.elements) {
    if (element.kind === "stroke") continue;
    minX = Math.min(minX, element.box.x);
    minY = Math.min(minY, element.box.y);
  }
  const dx = minX < 0 ? FLOW_INSET - minX : 0;
  const dy = minY < 0 ? FLOW_INSET - minY : 0;
  if (dx > 0 || dy > 0) {
    frame.box = {
      x: frame.box.x - dx,
      y: frame.box.y - dy,
      width: frame.box.width + dx,
      height: frame.box.height + dy
    };
    for (const element of frame.elements) {
      if (element.kind !== "stroke")
        element.box = { ...element.box, x: element.box.x + dx, y: element.box.y + dy };
    }
  }
  const width = Math.max(frame.box.width, contentRight(frame.elements));
  const height = Math.max(frame.box.height, contentBottom(frame.elements));
  if (width !== frame.box.width || height !== frame.box.height)
    frame.box = { ...frame.box, width, height };
}

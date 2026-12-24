/**
 * Pure gesture math for the pointer controller: drag rects, resize boxes,
 * and the rect lookups that let connectors follow a gesture live without
 * cloning the spec.
 */

import {
  connectorTargetBox,
  type Rect,
  type RectLookup
} from "../whiteboard/whiteboard-geometry.js";
import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import { shiftConnectors } from "./commands.js";
import type { Point } from "./hit-test.js";
import type { HandleName } from "./overlay.js";

/** Ids whose DOM moves with a drag: frames bring their board-level strokes. */
export function movingIds(spec: WhiteboardSpec, ids: string[]): string[] {
  const out = [...ids];
  for (const frame of spec.frames) {
    if (!ids.includes(frame.id)) continue;
    for (const element of frame.elements) if (element.kind === "stroke") out.push(element.id);
  }
  return out;
}

/** Board rects with the moving ids shifted (elements of a moving frame included). */
export function shiftedRects(
  spec: WhiteboardSpec,
  ids: string[],
  dx: number,
  dy: number
): RectLookup {
  const moving = new Set(ids);
  for (const frame of spec.frames) {
    if (moving.has(frame.id)) for (const element of frame.elements) moving.add(element.id);
  }
  return (id) => {
    const rect = connectorTargetBox(spec, id);
    return rect && moving.has(id) ? { ...rect, x: rect.x + dx, y: rect.y + dy } : rect;
  };
}

/** The spec with its connectors as the move will leave them — free ends and bends (connectors only; a cheap copy). */
export function shiftedConnectors(
  spec: WhiteboardSpec,
  ids: string[],
  dx: number,
  dy: number
): WhiteboardSpec {
  const connectors = shiftConnectors(spec, ids, dx, dy);
  return connectors ? { ...spec, connectors } : spec;
}

/** Board rects during a resize: the box itself, and a frame's contents ride its origin. */
export function resizedRects(
  spec: WhiteboardSpec,
  id: string,
  origin: Rect,
  box: Rect
): RectLookup {
  const frame = spec.frames.find((item) => item.id === id);
  const riding = new Set(
    frame
      ? frame.elements.filter((element) => element.kind !== "stroke").map((element) => element.id)
      : []
  );
  return (target) => {
    if (target === id) return { ...connectorTargetBox(spec, id), ...box };
    const rect = connectorTargetBox(spec, target);
    return rect && riding.has(target)
      ? { ...rect, x: rect.x + box.x - origin.x, y: rect.y + box.y - origin.y }
      : rect;
  };
}

export function squareCorner(start: Point, point: Point): Point {
  const side = Math.max(Math.abs(point.x - start.x), Math.abs(point.y - start.y));
  return {
    x: start.x + Math.sign(point.x - start.x || 1) * side,
    y: start.y + Math.sign(point.y - start.y || 1) * side
  };
}

export function normalizeRect(a: Point, b: Point): Rect {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(b.x - a.x),
    height: Math.abs(b.y - a.y)
  };
}

export function resizeBox(origin: Rect, handle: HandleName, dx: number, dy: number): Rect {
  let { x, y, width, height } = origin;
  if (handle.includes("e")) width = Math.max(8, origin.width + dx);
  if (handle.includes("s")) height = Math.max(8, origin.height + dy);
  if (handle.includes("w")) {
    width = Math.max(8, origin.width - dx);
    x = origin.x + origin.width - width;
  }
  if (handle.includes("n")) {
    height = Math.max(8, origin.height - dy);
    y = origin.y + origin.height - height;
  }
  return { x, y, width, height };
}

export function keepAspect(origin: Rect, box: Rect, handle: HandleName): Rect {
  const ratio = origin.width / Math.max(1, origin.height);
  const width = Math.max(box.width, box.height * ratio);
  const height = width / ratio;
  return {
    x: handle.includes("w") ? origin.x + origin.width - width : box.x,
    y: handle.includes("n") ? origin.y + origin.height - height : box.y,
    width,
    height
  };
}

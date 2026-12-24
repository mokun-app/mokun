/**
 * Spec-based hit testing in board pixels. Deterministic and DOM-free, so the
 * same answer holds in every host and in tests.
 */

import { connectorLabelPoint, connectorLayout } from "../whiteboard/whiteboard-connector-route.js";
import {
  elementBoardRect,
  elementBounds,
  pointsBounds,
  toElementSpace,
  type Rect
} from "../whiteboard/whiteboard-geometry.js";
import {
  boardOwner,
  elementOwners,
  ownedElements,
  visibleOwners,
  type ElementOwner
} from "../whiteboard/whiteboard-owners.js";
import type {
  WhiteboardElement,
  WhiteboardFrame,
  WhiteboardSpec
} from "../whiteboard/whiteboard-spec-types.js";

export type Hit =
  /** `frameId` is the owner: a frame id, or "" for a free board item. */
  | { kind: "element"; id: string; frameId: string }
  | { kind: "frame"; id: string }
  | { kind: "connector"; id: string };

export interface Point {
  x: number;
  y: number;
}

function inRect(point: Point, rect: Rect, pad = 0): boolean {
  return (
    point.x >= rect.x - pad &&
    point.x <= rect.x + rect.width + pad &&
    point.y >= rect.y - pad &&
    point.y <= rect.y + rect.height + pad
  );
}

export function distanceToSegment(point: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const t =
    lengthSq === 0
      ? 0
      : Math.max(0, Math.min(1, ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSq));
  return Math.hypot(point.x - (a.x + t * dx), point.y - (a.y + t * dy));
}

export function distanceToPolyline(point: Point, points: Point[]): number {
  let best = Number.POSITIVE_INFINITY;
  for (let index = 1; index < points.length; index += 1) {
    best = Math.min(best, distanceToSegment(point, points[index - 1]!, points[index]!));
  }
  return best;
}

function hitsElement(
  frame: ElementOwner,
  element: WhiteboardElement,
  point: Point,
  tolerance: number
): boolean {
  if (element.kind === "stroke") {
    for (let index = 1; index < element.points.length; index += 1) {
      if (
        distanceToSegment(point, element.points[index - 1]!, element.points[index]!) <=
        tolerance + element.width / 2
      ) {
        return true;
      }
    }
    return (
      element.points.length === 1 &&
      Math.hypot(point.x - element.points[0]!.x, point.y - element.points[0]!.y) <= tolerance
    );
  }
  const rect = elementBoardRect(frame, element);
  // A turned item is tested in its own frame.
  point = toElementSpace(rect, element.rotation, point);
  if (element.kind === "shape" && element.shape === "line") {
    const horizontal = element.box.width >= element.box.height;
    const a = horizontal
      ? { x: rect.x, y: rect.y + rect.height / 2 }
      : { x: rect.x + rect.width / 2, y: rect.y };
    const b = horizontal
      ? { x: rect.x + rect.width, y: rect.y + rect.height / 2 }
      : { x: rect.x + rect.width / 2, y: rect.y + rect.height };
    return distanceToSegment(point, a, b) <= tolerance + element.strokeWidth;
  }
  return inRect(point, rect);
}

/**
 * Topmost thing under a board point. `zoom` scales the grab tolerance;
 * `connectors: false` looks through connector lines (attaching an arrow).
 */
export function hitTest(
  spec: WhiteboardSpec,
  point: Point,
  zoom = 1,
  options: { connectors?: boolean } = {}
): Hit | null {
  const tolerance = 6 / zoom;
  for (const connector of options.connectors === false
    ? []
    : [...(spec.connectors ?? [])].reverse()) {
    const layout = connectorLayout(spec, connector);
    if (
      layout &&
      distanceToPolyline(point, layout.points) <= tolerance + (connector.width ?? 2) / 2
    ) {
      return { kind: "connector", id: connector.id };
    }
  }
  const owners = visibleOwners(spec);
  // Paint order, topmost first: strokes (board level), free items, then each frame.
  for (const owner of [...owners].reverse()) {
    for (const element of [...owner.elements].reverse()) {
      if (element.kind === "stroke" && hitsElement(owner, element, point, tolerance)) {
        return { kind: "element", id: element.id, frameId: owner.id };
      }
    }
  }
  const board = boardOwner(spec);
  for (const element of [...board.elements].reverse()) {
    if (element.kind !== "stroke" && hitsElement(board, element, point, tolerance)) {
      return { kind: "element", id: element.id, frameId: board.id };
    }
  }
  const frames = spec.frames.filter((frame) => !frame.hidden);
  for (const frame of [...frames].reverse()) {
    for (const element of [...frame.elements].reverse()) {
      if (element.kind !== "stroke" && hitsElement(frame, element, point, tolerance)) {
        return { kind: "element", id: element.id, frameId: frame.id };
      }
    }
    if (inRect(point, frame.box)) return { kind: "frame", id: frame.id };
    // The name chip above a frame grabs the frame too.
    if (
      inRect(point, {
        x: frame.box.x,
        y: frame.box.y - 28,
        width: Math.min(frame.box.width, 220),
        height: 28
      })
    ) {
      return { kind: "frame", id: frame.id };
    }
  }
  return null;
}

/** A connector label under a board point (its text box, estimated from 12 px type). */
export function labelAt(
  spec: WhiteboardSpec,
  point: Point,
  zoom = 1
): { id: string; index: number } | undefined {
  const pad = 4 / zoom;
  for (const connector of [...(spec.connectors ?? [])].reverse()) {
    if (!connector.labels?.length) continue;
    const layout = connectorLayout(spec, connector);
    if (!layout) continue;
    for (const [index, label] of connector.labels.entries()) {
      const at = connectorLabelPoint(layout, label.at);
      const width = label.text.length * 6.6 + 10;
      if (Math.abs(point.x - at.x) <= width / 2 + pad && Math.abs(point.y - at.y) <= 10 + pad)
        return { id: connector.id, index };
    }
  }
  return undefined;
}

/** Frame whose body contains the point (for inserts and re-parenting). */
export function frameAt(spec: WhiteboardSpec, point: Point): WhiteboardFrame | undefined {
  return [...spec.frames].reverse().find((frame) => !frame.hidden && inRect(point, frame.box));
}

/** Elements (not frames) touching a marquee rect, plus connectors lying fully inside it. */
export function elementsInRect(spec: WhiteboardSpec, rect: Rect): string[] {
  const ids: string[] = [];
  for (const { owner, element } of ownedElements(spec, { visibleOnly: true })) {
    const box = elementBounds(owner, element);
    const overlaps =
      box.x < rect.x + rect.width &&
      box.x + box.width > rect.x &&
      box.y < rect.y + rect.height &&
      box.y + box.height > rect.y;
    if (overlaps) ids.push(element.id);
  }
  for (const connector of spec.connectors ?? []) {
    const layout = connectorLayout(spec, connector);
    const box = layout ? pointsBounds(layout.points) : undefined;
    const inside =
      box &&
      box.x >= rect.x &&
      box.y >= rect.y &&
      box.x + box.width <= rect.x + rect.width &&
      box.y + box.height <= rect.y + rect.height;
    if (inside) ids.push(connector.id);
  }
  return ids;
}

/** Board rect of an id (element, frame, or connector bounding box). */
export function selectionRect(spec: WhiteboardSpec, id: string): Rect | undefined {
  for (const owner of elementOwners(spec)) {
    if (owner.id === id) return { ...owner.box };
    const element = owner.elements.find((item) => item.id === id);
    if (element) return elementBoardRect(owner, element);
  }
  const connector = (spec.connectors ?? []).find((item) => item.id === id);
  const layout = connector ? connectorLayout(spec, connector) : undefined;
  return layout ? pointsBounds(layout.points) : undefined;
}

export function unionRect(rects: Rect[]): Rect | undefined {
  if (rects.length === 0) return undefined;
  const x = Math.min(...rects.map((rect) => rect.x));
  const y = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
  return { x, y, width: right - x, height: bottom - y };
}

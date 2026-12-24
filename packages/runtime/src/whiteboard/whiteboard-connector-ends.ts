/**
 * Where a connector touches its ends: the side it uses, the anchor on the
 * drawn outline (a circle's rim, a triangle's slope — not the bounding box),
 * and the direction it leaves in. A turned item turns its sides with it; a
 * box holding the other end (a frame and its own item) is left from the
 * inside. The router (whiteboard-connector-route.ts), the editor's snap dots,
 * and hit testing all ask here. Browser-safe.
 */

import { pointRect, type EndBox, type Point, type Rect } from "./whiteboard-geometry.js";
import { shapeOutlineHit } from "./whiteboard-shapes.js";
import type { WhiteboardConnectorSide } from "./whiteboard-spec-types.js";

export type ConnectorSide = WhiteboardConnectorSide;
export const CONNECTOR_SIDES: ReadonlyArray<ConnectorSide> = ["top", "right", "bottom", "left"];

export const SIDE_NORMAL: Record<ConnectorSide, Point> = {
  top: { x: 0, y: -1 },
  right: { x: 1, y: 0 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 }
};

export const isPointBox = (box: Rect): boolean => box.width === 0 && box.height === 0;

export const boxCenter = (box: Rect): Point => ({
  x: box.x + box.width / 2,
  y: box.y + box.height / 2
});

function turn(vector: Point, degrees: number | undefined): Point {
  if (!degrees) return vector;
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  return { x: vector.x * cos - vector.y * sin, y: vector.x * sin + vector.y * cos };
}

/** A board point in the box's own (unturned) frame. */
function toLocal(box: EndBox, point: Point): Point {
  const center = boxCenter(box);
  const local = turn(
    { x: point.x - center.x, y: point.y - center.y },
    box.rotation ? -box.rotation : 0
  );
  return { x: center.x + local.x, y: center.y + local.y };
}

/** Where a ray from the box center along a LOCAL direction leaves the outline, in board pixels. */
function outlineAlong(box: EndBox, direction: Point): Point {
  const center = boxCenter(box);
  if (isPointBox(box) || (direction.x === 0 && direction.y === 0)) return center;
  const hit = shapeOutlineHit(box.shape ?? "rect", box.width, box.height, direction.x, direction.y);
  const offset = turn({ x: hit.x - box.width / 2, y: hit.y - box.height / 2 }, box.rotation);
  return { x: center.x + offset.x, y: center.y + offset.y };
}

/** Anchor of a side: where the side's normal from the center meets the outline. */
export function sideAnchor(box: EndBox, side: ConnectorSide): Point {
  return outlineAlong(box, SIDE_NORMAL[side]);
}

/** Outward normal of a side on the board (turned with the item). */
export function sideNormal(box: EndBox, side: ConnectorSide): Point {
  return turn(SIDE_NORMAL[side], box.rotation);
}

/** Where the segment from the box center toward a board point leaves the outline. */
export function outlineToward(box: EndBox, target: Point): Point {
  const local = toLocal(box, target);
  const center = boxCenter(box);
  return outlineAlong(box, { x: local.x - center.x, y: local.y - center.y });
}

/** `outer` strictly holds `inner` (a frame and an item inside it). */
export function holds(outer: Rect, inner: Rect): boolean {
  if (isPointBox(outer) || isPointBox(inner)) return false;
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height &&
    (inner.width < outer.width || inner.height < outer.height)
  );
}

/** The inner box's side closest to the outer box's edge — both ends use it. */
function nearestInnerSide(outer: Rect, inner: Rect): ConnectorSide {
  const gaps: Array<[ConnectorSide, number]> = [
    ["top", inner.y - outer.y],
    ["right", outer.x + outer.width - (inner.x + inner.width)],
    ["bottom", outer.y + outer.height - (inner.y + inner.height)],
    ["left", inner.x - outer.x]
  ];
  return gaps.reduce((best, entry) => (entry[1] < best[1] ? entry : best))[0];
}

/** Axis-aligned facing sides: the axis with the wider gap wins. */
function axisFacing(a: Rect, b: Rect): [ConnectorSide, ConnectorSide] {
  const gapX = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width));
  const gapY = Math.max(b.y - (a.y + a.height), a.y - (b.y + b.height));
  const dx = b.x + b.width / 2 - (a.x + a.width / 2);
  const dy = b.y + b.height / 2 - (a.y + a.height / 2);
  if (gapX >= gapY) return dx >= 0 ? ["right", "left"] : ["left", "right"];
  return dy >= 0 ? ["bottom", "top"] : ["top", "bottom"];
}

/** The side of a (possibly turned) box that faces a board point. */
function sideFacing(box: EndBox, point: Point): ConnectorSide {
  return axisFacing(box, pointRect(toLocal(box, point)))[0];
}

/**
 * The sides of `a` and `b` that face each other. Nested boxes share the
 * inner box's side nearest the outer edge; turned boxes pick in their own frame.
 */
export function facingSides(a: EndBox, b: EndBox): [ConnectorSide, ConnectorSide] {
  if (holds(a, b)) {
    const side = nearestInnerSide(a, b);
    return [side, side];
  }
  if (holds(b, a)) {
    const side = nearestInnerSide(b, a);
    return [side, side];
  }
  if (a.rotation || b.rotation) return [sideFacing(a, boxCenter(b)), sideFacing(b, boxCenter(a))];
  return axisFacing(a, b);
}

/**
 * Direction an end leaves its box: out through the side — or, when the box
 * holds the other end, into it (the line runs inside the frame).
 */
export function leaveDirection(box: EndBox, side: ConnectorSide, other: Rect): Point {
  const normal = sideNormal(box, side);
  return holds(box, other) ? { x: -normal.x, y: -normal.y } : normal;
}

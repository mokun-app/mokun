/**
 * Whiteboard geometry in BOARD pixels — one place for "where is this thing",
 * shared by the HTML renderer, the PNG/PDF export, and the editor core.
 * Connector paths live in whiteboard-connector-route.ts.
 * Element boxes are frame-relative; strokes carry board-space points.
 * Browser-safe.
 */

import { visibleOwners } from "./whiteboard-owners.js";
import type { WhiteboardShapeKind } from "./whiteboard-shapes.js";
import type { WhiteboardElement, WhiteboardSpec } from "./whiteboard-spec-types.js";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Board rect of an element; `owner` is its frame, or the board layer (origin 0,0). */
export function elementBoardRect(
  owner: { box: { x: number; y: number } },
  element: WhiteboardElement
): Rect {
  if (element.kind === "stroke") {
    const xs = element.points.map((point) => point.x);
    const ys = element.points.map((point) => point.y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    return {
      x: minX,
      y: minY,
      width: Math.max(1, Math.max(...xs) - minX),
      height: Math.max(1, Math.max(...ys) - minY)
    };
  }
  return {
    x: owner.box.x + element.box.x,
    y: owner.box.y + element.box.y,
    width: element.box.width,
    height: element.box.height
  };
}

/** Axis-aligned bounds of a rect turned `degrees` clockwise around its center. */
export function rotatedBounds(rect: Rect, degrees: number | undefined): Rect {
  if (!degrees) return rect;
  const radians = (degrees * Math.PI) / 180;
  const cos = Math.abs(Math.cos(radians));
  const sin = Math.abs(Math.sin(radians));
  const width = rect.width * cos + rect.height * sin;
  const height = rect.width * sin + rect.height * cos;
  return {
    x: rect.x + (rect.width - width) / 2,
    y: rect.y + (rect.height - height) / 2,
    width,
    height
  };
}

/** Where an element really covers the board: its box, widened by its rotation. */
export function elementBounds(
  owner: { box: { x: number; y: number } },
  element: WhiteboardElement
): Rect {
  return rotatedBounds(elementBoardRect(owner, element), element.rotation);
}

/** A board point in an element's own (unrotated) frame — hit testing a turned item. */
export function toElementSpace(rect: Rect, degrees: number | undefined, point: Point): Point {
  if (!degrees) return point;
  const radians = (-degrees * Math.PI) / 180;
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  const dx = point.x - cx;
  const dy = point.y - cy;
  return {
    x: cx + dx * Math.cos(radians) - dy * Math.sin(radians),
    y: cy + dx * Math.sin(radians) + dy * Math.cos(radians)
  };
}

/** Board bounds of an element or frame id (hidden frames and their contents: none). */
export function targetBoardRect(spec: WhiteboardSpec, id: string): Rect | undefined {
  for (const owner of visibleOwners(spec)) {
    if (owner.id === id) return { ...owner.box };
    const element = owner.elements.find((item) => item.id === id);
    if (element) return elementBounds(owner, element);
  }
  return undefined;
}

/**
 * What a connector end attaches to: the item's own (unturned) box plus its
 * turn and outline, so the end lands on the drawn shape. A free end is 0×0.
 */
export interface EndBox extends Rect {
  rotation?: number;
  shape?: WhiteboardShapeKind;
}

/** Connector end box of an element or frame id (hidden frames and their contents: none). */
export function connectorTargetBox(spec: WhiteboardSpec, id: string): EndBox | undefined {
  for (const owner of visibleOwners(spec)) {
    if (owner.id === id) return { ...owner.box };
    const element = owner.elements.find((item) => item.id === id);
    if (!element) continue;
    const rect = elementBoardRect(owner, element);
    if (element.kind === "stroke") return rect;
    return {
      ...rect,
      ...(element.rotation ? { rotation: element.rotation } : {}),
      ...(element.kind === "shape" ? { shape: element.shape } : {})
    };
  }
  return undefined;
}

export interface Point {
  x: number;
  y: number;
}

export const distance = (a: Point, b: Point): number => Math.hypot(b.x - a.x, b.y - a.y);

/** A free connector end as a rect: 0×0 at the point. */
export const pointRect = (point: Point): Rect => ({ x: point.x, y: point.y, width: 0, height: 0 });

/** Point at a fraction of a polyline's length. */
export function pointAlong(points: Point[], fraction: number): Point {
  const lengths = points.slice(1).map((point, index) => distance(points[index]!, point));
  let remaining = lengths.reduce((sum, length) => sum + length, 0) * fraction;
  for (const [index, length] of lengths.entries()) {
    if (remaining <= length && length > 0) {
      const a = points[index]!;
      const b = points[index + 1]!;
      return {
        x: a.x + ((b.x - a.x) * remaining) / length,
        y: a.y + ((b.y - a.y) * remaining) / length
      };
    }
    remaining -= length;
  }
  return points[points.length - 1] ?? { x: 0, y: 0 };
}

export function pointsBounds(points: Point[]): Rect {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const x = Math.min(...xs);
  const y = Math.min(...ys);
  return {
    x,
    y,
    width: Math.max(1, Math.max(...xs) - x),
    height: Math.max(1, Math.max(...ys) - y)
  };
}

/** Connector end boxes by id — a live gesture routes against boxes mid-drag. */
export type RectLookup = (id: string) => EndBox | undefined;

/**
 * At most `max` points along a polyline, evenly thinned (first and last kept):
 * a long pen stroke keeps its whole shape instead of losing its tail.
 */
export function thinPoints<T extends Point>(points: ReadonlyArray<T>, max: number): T[] {
  if (points.length <= max || max < 2) return points.slice(0, Math.max(0, max));
  const out: T[] = [];
  const step = (points.length - 1) / (max - 1);
  for (let index = 0; index < max; index += 1) out.push(points[Math.round(index * step)]!);
  return out;
}

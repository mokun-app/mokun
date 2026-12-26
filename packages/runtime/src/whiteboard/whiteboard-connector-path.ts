/**
 * The path strings of a connector: point arithmetic, arrowheads, and the
 * straight, curved or elbow line between them. Browser-safe.
 */

import { holds, isPointBox } from "./whiteboard-connector-ends.js";
import { ELBOW_STUB, elbowPoints, elbowThrough } from "./whiteboard-connector-elbow.js";
import { distance, rotatedBounds, type EndBox, type Point } from "./whiteboard-geometry.js";
import type { WhiteboardConnectorShape } from "./whiteboard-spec-types.js";

const ELBOW_RADIUS = 10; // @provenance design
const CURVE_SAMPLES = 24; // @provenance design

export const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
export const scale = (a: Point, k: number): Point => ({ x: a.x * k, y: a.y * k });

export function unit(from: Point, to: Point, fallback: Point = { x: 1, y: 0 }): Point {
  const length = distance(from, to);
  return length < 1e-6 ? fallback : { x: (to.x - from.x) / length, y: (to.y - from.y) / length };
}

function fmt(value: number): number {
  return Math.round(value * 100) / 100;
}

function pt(point: Point): string {
  return `${fmt(point.x)} ${fmt(point.y)}`;
}

export function arrowHead(tip: Point, direction: Point, length: number): string {
  const base = add(tip, scale(direction, -length));
  const normal = { x: -direction.y, y: direction.x };
  const half = length * 0.42;
  return `M ${pt(tip)} L ${pt(add(base, scale(normal, half)))} L ${pt(add(base, scale(normal, -half)))} Z`;
}

function cubicAt(p0: Point, c1: Point, c2: Point, p1: Point, t: number): Point {
  const u = 1 - t;
  const a = u * u * u;
  const b = 3 * u * u * t;
  const c = 3 * u * t * t;
  const d = t * t * t;
  return {
    x: a * p0.x + b * c1.x + c * c2.x + d * p1.x,
    y: a * p0.y + b * c1.y + c * c2.y + d * p1.y
  };
}

function roundedPolyline(points: Point[], radius: number): string {
  let d = `M ${pt(points[0]!)}`;
  for (let index = 1; index < points.length - 1; index += 1) {
    const previous = points[index - 1]!;
    const corner = points[index]!;
    const next = points[index + 1]!;
    const r = Math.min(radius, distance(previous, corner) / 2, distance(corner, next) / 2);
    d += ` L ${pt(add(corner, scale(unit(corner, previous), r)))} Q ${pt(corner)} ${pt(add(corner, scale(unit(corner, next), r)))}`;
  }
  return `${d} L ${pt(points[points.length - 1]!)}`;
}

/**
 * Smooth curve through bend points (Catmull-Rom as cubic Béziers); the end
 * tangents follow the leave/enter directions so the ends stay perpendicular.
 */
function curveThrough(points: Point[], dS: Point, dE: Point): { d: string; samples: Point[] } {
  const last = points.length - 1;
  const tangents = points.map((point, index) => {
    if (index === 0) return scale(dS, Math.min(220, distance(point, points[1]!)));
    if (index === last) return scale(dE, Math.min(220, distance(points[last - 1]!, point)));
    return scale(
      {
        x: points[index + 1]!.x - points[index - 1]!.x,
        y: points[index + 1]!.y - points[index - 1]!.y
      },
      0.5
    );
  });
  let d = `M ${pt(points[0]!)}`;
  const samples: Point[] = [points[0]!];
  for (let index = 0; index < last; index += 1) {
    const p0 = points[index]!;
    const p1 = points[index + 1]!;
    const c1 = add(p0, scale(tangents[index]!, 1 / 3));
    const c2 = add(p1, scale(tangents[index + 1]!, -1 / 3));
    d += ` C ${pt(c1)} ${pt(c2)} ${pt(p1)}`;
    for (let step = 1; step <= 12; step += 1) samples.push(cubicAt(p0, c1, c2, p1, step / 12));
  }
  return { d, samples };
}

/** The drawn line between the arrowheads: its SVG path and the polyline along it. */
export function drawnLine(
  from: EndBox,
  to: EndBox,
  shape: WhiteboardConnectorShape,
  line: {
    lineStart: Point;
    lineEnd: Point;
    dirStart: Point;
    dirEnd: Point;
    waypoints: Point[];
  }
): { d: string; path: Point[] } {
  const { lineStart, lineEnd, dirStart, dirEnd, waypoints } = line;
  let d: string;
  let path: Point[];
  if (shape === "straight") {
    path = [lineStart, ...waypoints, lineEnd];
    d = `M ${path.map(pt).join(" L ")}`;
  } else if (shape === "elbow") {
    // Detour around the boxes it joins — except a box that holds the other end.
    const clear = [from, to]
      .filter((box) => !isPointBox(box) && !holds(box, box === from ? to : from))
      .map((box) => rotatedBounds(box, box.rotation));
    path =
      waypoints.length > 0
        ? elbowThrough(lineStart, dirStart, waypoints, lineEnd, dirEnd, clear)
        : elbowPoints(lineStart, dirStart, lineEnd, dirEnd, ELBOW_STUB, clear);
    d =
      path.length > 1 ? roundedPolyline(path, ELBOW_RADIUS) : `M ${pt(lineStart)} L ${pt(lineEnd)}`;
  } else if (waypoints.length > 0) {
    const curve = curveThrough([lineStart, ...waypoints, lineEnd], dirStart, dirEnd);
    d = curve.d;
    path = curve.samples;
  } else {
    // Never reach past the other end: a short curve would loop back into its source.
    const span = distance(lineStart, lineEnd);
    const reach = Math.min(220, Math.max(Math.min(16, span), span * 0.45));
    const c1 = add(lineStart, scale(dirStart, reach));
    const c2 = add(lineEnd, scale(dirEnd, -reach));
    d = `M ${pt(lineStart)} C ${pt(c1)} ${pt(c2)} ${pt(lineEnd)}`;
    path = Array.from({ length: CURVE_SAMPLES + 1 }, (_, index) =>
      cubicAt(lineStart, c1, c2, lineEnd, index / CURVE_SAMPLES)
    );
  }
  return { d, path };
}

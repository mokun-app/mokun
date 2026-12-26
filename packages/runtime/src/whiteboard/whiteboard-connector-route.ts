/**
 * The one connector router: every arrow's path, arrowheads, and label spots
 * in board pixels — the renderer, the raster export, hit testing, and the
 * editor's live preview all draw from it. Curved and elbow paths leave and
 * enter perpendicular to a box side (the facing side unless pinned); a free
 * end has no side and points at its neighbor; bend points (waypoints) are
 * passed through by every shape. Browser-safe.
 */

import {
  boxCenter,
  facingSides,
  holds,
  isPointBox,
  leaveDirection,
  outlineToward,
  sideAnchor,
  type ConnectorSide
} from "./whiteboard-connector-ends.js";
import { add, arrowHead, drawnLine, scale, unit } from "./whiteboard-connector-path.js";
import {
  connectorTargetBox,
  distance,
  pointAlong,
  pointRect,
  type EndBox,
  type Point,
  type RectLookup
} from "./whiteboard-geometry.js";
import type { WhiteboardConnector, WhiteboardSpec } from "./whiteboard-spec-types.js";

export {
  CONNECTOR_SIDES,
  facingSides,
  sideAnchor,
  type ConnectorSide
} from "./whiteboard-connector-ends.js";
export { elbowPoints } from "./whiteboard-connector-elbow.js";

/**
 * Gap between a box edge and the connector tip (shrinks when the ends nearly touch).
 * @provenance design
 */
const TIP_GAP = 4;

/** Nearest axis direction — an elbow route only runs horizontally or vertically. */
function axisOf(vector: Point): Point {
  return Math.abs(vector.x) >= Math.abs(vector.y)
    ? { x: Math.sign(vector.x) || 1, y: 0 }
    : { x: 0, y: Math.sign(vector.y) || 1 };
}

function resolveSides(
  from: EndBox,
  to: EndBox,
  options: ConnectorRouteOptions
): [ConnectorSide, ConnectorSide] {
  if (options.fromSide && options.toSide) return [options.fromSide, options.toSide];
  if (options.fromSide)
    return [options.fromSide, facingSides(to, pointRect(sideAnchor(from, options.fromSide)))[0]];
  if (options.toSide)
    return [facingSides(from, pointRect(sideAnchor(to, options.toSide)))[0], options.toSide];
  return facingSides(from, to);
}

export type ConnectorRouteOptions = Partial<
  Pick<WhiteboardConnector, "style" | "shape" | "fromSide" | "toSide" | "width" | "waypoints">
>;

export interface ConnectorGeometry {
  /** SVG path of the line in board pixels. */
  d: string;
  /** Filled arrowhead paths (0–2). */
  heads: string[];
  /** Polyline along the whole connector, tips included — hit testing and bounds. */
  points: Point[];
  /** Polyline of the drawn line itself — label positions and dragging along it. */
  path: Point[];
  /** Tip at the `from` end and at the `to` end. */
  start: Point;
  end: Point;
}

/** Arrowhead length for a stroke width. */
export function connectorHeadLength(width: number): number {
  return 7 + width * 2.5;
}

interface ConnectorAnchors {
  anchorFrom: Point;
  anchorTo: Point;
  /** Directions each end leaves its box in (the `to` end is entered against its own). */
  outFrom: Point;
  outTo: Point;
  /** False for a free straight line, which runs center to center. */
  sided: boolean;
}

/** Where each end meets its outline, and the direction it leaves in. */
function connectorAnchors(
  from: EndBox,
  to: EndBox,
  options: ConnectorRouteOptions
): ConnectorAnchors {
  const shape = options.shape ?? "curved";
  const bends = options.waypoints ?? [];
  // What each end faces: the first / last bend point, else the other end.
  const towardFrom = bends.length > 0 ? pointRect(bends[0]!) : to;
  const towardTo = bends.length > 0 ? pointRect(bends[bends.length - 1]!) : from;
  const nested = holds(from, to) || holds(to, from);
  let anchorFrom: Point;
  let anchorTo: Point;
  let outFrom: Point;
  let outTo: Point;
  let sided = true;
  if (shape === "straight" && !options.fromSide && !options.toSide && !nested) {
    sided = false;
    anchorFrom = outlineToward(from, boxCenter(towardFrom));
    anchorTo = outlineToward(to, boxCenter(towardTo));
    outFrom = unit(anchorFrom, bends[0] ?? anchorTo, unit(boxCenter(from), boxCenter(to)));
    outTo = unit(anchorTo, bends[bends.length - 1] ?? anchorFrom, scale(outFrom, -1));
  } else {
    const [fromSide, toSide]: [ConnectorSide, ConnectorSide] =
      bends.length > 0
        ? [
            options.fromSide ?? facingSides(from, towardFrom)[0],
            options.toSide ?? facingSides(towardTo, to)[1]
          ]
        : resolveSides(from, to, options);
    anchorFrom = sideAnchor(from, fromSide);
    anchorTo = sideAnchor(to, toSide);
    outFrom = leaveDirection(from, fromSide, to);
    outTo = leaveDirection(to, toSide, from);
  }
  return { anchorFrom, anchorTo, outFrom, outTo, sided };
}

/** Tangents at the two tips: what the arrowheads point along. */
function endDirections(
  from: EndBox,
  to: EndBox,
  shape: NonNullable<ConnectorRouteOptions["shape"]>,
  route: {
    start: Point;
    end: Point;
    waypoints: Point[];
    outFrom: Point;
    outTo: Point;
    sided: boolean;
  }
): [Point, Point] {
  const { start, end, waypoints, outFrom, outTo, sided } = route;
  let dirStart: Point;
  let dirEnd: Point;
  if (!sided || shape === "straight") {
    dirStart = unit(start, waypoints[0] ?? end, outFrom);
    dirEnd = unit(waypoints[waypoints.length - 1] ?? start, end, dirStart);
  } else {
    dirStart = outFrom;
    dirEnd = scale(outTo, -1);
    // A free end has no side: on a curve it points at its neighbor, so a
    // line with two free ends is straight and one free end bends gently.
    if (shape === "curved") {
      if (isPointBox(from)) dirStart = unit(start, waypoints[0] ?? end, dirStart);
      if (isPointBox(to)) dirEnd = unit(waypoints[waypoints.length - 1] ?? start, end, dirEnd);
    }
    if (shape === "elbow") {
      dirStart = axisOf(dirStart);
      dirEnd = axisOf(dirEnd);
    }
  }
  return [dirStart, dirEnd];
}

/**
 * Route one connector between two end boxes (a 0×0 box is a free end).
 * Curved and elbow paths leave and enter perpendicular to a side of the drawn
 * outline (the side facing the neighbor — the other end, or the nearest bend
 * point — unless pinned); an unpinned straight line runs center to center,
 * clipped at the outlines. Every shape passes through the bend points; an
 * elbow detours around the end boxes instead of cutting through them.
 */
export function connectorGeometry(
  from: EndBox,
  to: EndBox,
  options: ConnectorRouteOptions = {}
): ConnectorGeometry {
  const width = options.width ?? 2;
  const shape = options.shape ?? "curved";
  const style = options.style ?? "arrow";
  const bends = options.waypoints ?? [];
  const { anchorFrom, anchorTo, outFrom, outTo, sided } = connectorAnchors(from, to, options);
  // A free end sits exactly on its point; an attached end keeps a small gap —
  // never more than a quarter of the distance, so close ends never cross over.
  const gap = Math.min(TIP_GAP, distance(anchorFrom, anchorTo) / 4);
  const start = add(anchorFrom, scale(outFrom, isPointBox(from) ? 0 : gap));
  const end = add(anchorTo, scale(outTo, isPointBox(to) ? 0 : gap));
  const full = connectorHeadLength(width);
  // Bend points inside an arrowhead would drag the line back past its tip.
  const waypoints = bends.filter(
    (point) =>
      distance(point, start) > (style === "both" ? full : 0) + 1 &&
      distance(point, end) > (style === "line" ? 0 : full) + 1
  );
  const [dirStart, dirEnd] = endDirections(from, to, shape, {
    start,
    end,
    waypoints,
    outFrom,
    outTo,
    sided
  });
  // The line stops inside each arrowhead so its butt never pokes past the tip;
  // a head never takes more than its share of a short line.
  const headRoom = style === "both" && waypoints.length === 0 ? 0.4 : 0.6;
  const heads: string[] = [];
  let lineStart = start;
  let lineEnd = end;
  if (style !== "line") {
    const head = Math.min(full, distance(end, waypoints[waypoints.length - 1] ?? start) * headRoom);
    heads.push(arrowHead(end, dirEnd, head));
    lineEnd = add(end, scale(dirEnd, -head * 0.8));
  }
  if (style === "both") {
    const head = Math.min(full, distance(start, waypoints[0] ?? end) * headRoom);
    heads.push(arrowHead(start, scale(dirStart, -1), head));
    lineStart = add(start, scale(dirStart, head * 0.8));
  }
  const { d, path } = drawnLine(from, to, shape, {
    lineStart,
    lineEnd,
    dirStart,
    dirEnd,
    waypoints
  });
  const points = [start, ...path, end];
  return { d, heads, points, path: path.length > 1 ? path : points, start, end };
}

/** Where a label sits: `at` (0 = from, 1 = to) along the drawn line. */
export function connectorLabelPoint(geometry: ConnectorGeometry, at: number): Point {
  return pointAlong(geometry.path, at);
}

/** Fraction along the drawn line closest to a board point (dragging a label along it). */
export function connectorFractionAt(geometry: ConnectorGeometry, point: Point): number {
  const path = geometry.path;
  const lengths = path.slice(1).map((next, index) => distance(path[index]!, next));
  const length = lengths.reduce((sum, value) => sum + value, 0) || 1;
  let total = 0;
  let best = { gap: Number.POSITIVE_INFINITY, at: 0.5 };
  for (const [index, segment] of lengths.entries()) {
    const a = path[index]!;
    const b = path[index + 1]!;
    const t =
      segment === 0
        ? 0
        : Math.max(
            0,
            Math.min(
              1,
              ((point.x - a.x) * (b.x - a.x) + (point.y - a.y) * (b.y - a.y)) / (segment * segment)
            )
          );
    const gap = distance(point, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    if (gap < best.gap) best = { gap, at: (total + segment * t) / length };
    total += segment;
  }
  return Math.round(best.at * 1000) / 1000;
}

/** End box of one connector end: the attached item's box, or the free point. */
export function connectorEndRect(
  spec: WhiteboardSpec,
  connector: WhiteboardConnector,
  end: "from" | "to",
  rectOf: RectLookup = (id) => connectorTargetBox(spec, id)
): EndBox | undefined {
  const id = end === "from" ? connector.from : connector.to;
  if (id !== undefined) return rectOf(id);
  const point = end === "from" ? connector.fromPoint : connector.toPoint;
  return point ? pointRect(point) : undefined;
}

/**
 * Geometry of a stored connector. `rectOf` lets a live gesture route against
 * boxes that are mid-drag without cloning the spec.
 */
export function connectorLayout(
  spec: WhiteboardSpec,
  connector: WhiteboardConnector,
  rectOf: RectLookup = (id) => connectorTargetBox(spec, id)
): ConnectorGeometry | undefined {
  const from = connectorEndRect(spec, connector, "from", rectOf);
  const to = connectorEndRect(spec, connector, "to", rectOf);
  return from && to ? connectorGeometry(from, to, connector) : undefined;
}

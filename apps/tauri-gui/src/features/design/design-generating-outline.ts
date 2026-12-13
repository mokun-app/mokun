/**
 * The strokes a sketch primitive is drawn with, in unit-sheet coordinates (x
 * and y both 0…1 across the sheet). One geometry feeds the stroke and the
 * fill. Mirrors Mac `DesignGeneratingOutline.swift`.
 */

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type SketchKind =
  | "block"
  | "bar"
  | "circle"
  | "ellipse"
  | "image"
  | "button"
  | "chart"
  | "cube"
  | "phone";

export interface Outline {
  /** Open polylines, drawn in order; a closed shape repeats its first point. */
  strokes: Point[][];
  /** The area a soft fill covers. */
  fill: Point[];
  /**
   * Sheet width over height: lengths are measured in this corrected space so
   * a stroke advances at an even visual speed whatever the sheet's shape.
   */
  aspect: number;
}

/** The series a chart plots, as heights 0…1. */
const CHART_SERIES = [0.6, 0.45, 0.55, 0.3, 0.4, 0.2, 0.3, 0.12, 0.18] as const;

const span = (a: Point, b: Point, aspect: number): number =>
  Math.hypot((b.x - a.x) * aspect, b.y - a.y);

function strokeLength(stroke: readonly Point[], aspect: number): number {
  let total = 0;
  for (let i = 1; i < stroke.length; i += 1) total += span(stroke[i - 1]!, stroke[i]!, aspect);
  return total;
}

function lift(from: readonly Point[], next: readonly Point[], aspect: number): number {
  const end = from[from.length - 1];
  const start = next[0];
  return end && start ? span(end, start, aspect) : 0;
}

/** The way along the strokes, the lifts between them included. */
export function outlineLength(outline: Outline): number {
  const { strokes, aspect } = outline;
  let total = 0;
  strokes.forEach((stroke, i) => {
    total += strokeLength(stroke, aspect);
    const next = strokes[i + 1];
    if (next) total += lift(stroke, next, aspect);
  });
  return total;
}

const pointAt = (a: Point, b: Point, t: number): Point =>
  t <= 0 ? a : t >= 1 ? b : { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };

/** The strokes cut off after `fraction` (0…1) of their total length. */
export function trimOutline(outline: Outline, fraction: number): Point[][] {
  const { strokes, aspect } = outline;
  const high = Math.max(0, Math.min(1, fraction)) * outlineLength(outline);
  if (high <= 0) return [];
  let offset = 0;
  const result: Point[][] = [];
  strokes.forEach((stroke, position) => {
    if (position > 0) offset += lift(strokes[position - 1]!, stroke, aspect);
    let piece: Point[] = [];
    for (let i = 1; i < stroke.length; i += 1) {
      const a = stroke[i - 1]!;
      const b = stroke[i]!;
      const length = span(a, b, aspect);
      const near = offset;
      offset += length;
      if (near >= high) {
        if (piece.length > 0) result.push(piece);
        piece = [];
        continue;
      }
      const to = length > 0 ? Math.min(high - near, length) / length : 1;
      if (piece.length === 0) piece.push(a);
      piece.push(pointAt(a, b, to));
    }
    if (piece.length > 0) result.push(piece);
  });
  return result;
}

/** A rounded rectangle walked clockwise from just after its top-left corner; `round` is the radius as a share of the shorter side. */
function roundedRing(rect: Rect, aspect: number, round: number): Point[] {
  const radiusY = Math.min(rect.width * aspect, rect.height) * round;
  const radiusX = radiusY / aspect;
  const right = rect.x + rect.width;
  const bottom = rect.y + rect.height;
  const corners = [
    { cx: right - radiusX, cy: rect.y + radiusY, start: -Math.PI / 2 },
    { cx: right - radiusX, cy: bottom - radiusY, start: 0 },
    { cx: rect.x + radiusX, cy: bottom - radiusY, start: Math.PI / 2 },
    { cx: rect.x + radiusX, cy: rect.y + radiusY, start: Math.PI }
  ];
  const ring: Point[] = [];
  for (const corner of corners) {
    for (let step = 0; step <= 4; step += 1) {
      const angle = corner.start + (step / 4) * (Math.PI / 2);
      ring.push({
        x: corner.cx + Math.cos(angle) * radiusX,
        y: corner.cy + Math.sin(angle) * radiusY
      });
    }
  }
  ring.push(ring[0]!);
  return ring;
}

const closed = (ring: Point[], aspect: number, strokes: Point[][] = [ring]): Outline => ({
  strokes,
  fill: ring,
  aspect
});

function ellipse(rect: Rect, aspect: number): Outline {
  const ring: Point[] = [];
  for (let step = 0; step <= 36; step += 1) {
    const angle = (step / 36) * 2 * Math.PI - Math.PI / 2;
    ring.push({
      x: rect.x + rect.width / 2 + (Math.cos(angle) * rect.width) / 2,
      y: rect.y + rect.height / 2 + (Math.sin(angle) * rect.height) / 2
    });
  }
  return closed(ring, aspect);
}

function image(rect: Rect, aspect: number): Outline {
  const ring = roundedRing(rect, aspect, 0.06);
  const right = rect.x + rect.width;
  const bottom = rect.y + rect.height;
  return closed(ring, aspect, [
    ring,
    [
      { x: rect.x, y: rect.y },
      { x: right, y: bottom }
    ],
    [
      { x: right, y: rect.y },
      { x: rect.x, y: bottom }
    ]
  ]);
}

function phone(rect: Rect, aspect: number): Outline {
  const ring = roundedRing(rect, aspect, 0.2);
  const mid = rect.x + rect.width / 2;
  const y = rect.y + rect.height * 0.03;
  return closed(ring, aspect, [
    ring,
    [
      { x: mid - rect.width * 0.14, y },
      { x: mid + rect.width * 0.14, y }
    ]
  ]);
}

function chart(rect: Rect, aspect: number, pulse: number): Outline {
  const right = rect.x + rect.width;
  const bottom = rect.y + rect.height;
  const axes = [
    { x: rect.x, y: rect.y },
    { x: rect.x, y: bottom },
    { x: right, y: bottom }
  ];
  const last = CHART_SERIES.length - 1;
  const line = CHART_SERIES.map((value, index) => ({
    x: rect.x + rect.width * (0.04 + (0.96 * index) / last),
    y: rect.y + rect.height * (0.06 + 0.88 * (1 - value) + pulse * 0.025 * Math.cos(index * 1.7))
  }));
  const area = [...line, { x: right, y: bottom }, { x: line[0]!.x, y: bottom }];
  return { strokes: [axes, line], fill: area, aspect };
}

/** An isometric box: hexagon silhouette plus the three inner edges. */
function cube(rect: Rect, aspect: number): Outline {
  const mid = rect.x + rect.width / 2;
  const right = rect.x + rect.width;
  const at = (x: number, share: number): Point => ({ x, y: rect.y + rect.height * share });
  const top = at(mid, 0);
  const upperRight = at(right, 0.25);
  const lowerRight = at(right, 0.75);
  const bottom = at(mid, 1);
  const lowerLeft = at(rect.x, 0.75);
  const upperLeft = at(rect.x, 0.25);
  const center = at(mid, 0.5);
  const hull = [top, upperRight, lowerRight, bottom, lowerLeft, upperLeft, top];
  return closed(hull, aspect, [hull, [upperLeft, center, upperRight], [center, bottom]]);
}

/** `pulse` (-1…1) breathes a chart's line; other kinds ignore it. */
export function makeOutline(kind: SketchKind, rect: Rect, aspect: number, pulse = 0): Outline {
  switch (kind) {
    case "block":
      return closed(roundedRing(rect, aspect, 0.14), aspect);
    case "bar":
      return closed(roundedRing(rect, aspect, 0.5), aspect);
    case "button":
      return closed(roundedRing(rect, aspect, 0.32), aspect);
    case "phone":
      return phone(rect, aspect);
    case "image":
      return image(rect, aspect);
    case "circle": {
      const width = rect.height / aspect;
      return ellipse(
        { x: rect.x + rect.width / 2 - width / 2, y: rect.y, width, height: rect.height },
        aspect
      );
    }
    case "ellipse":
      return ellipse(rect, aspect);
    case "chart":
      return chart(rect, aspect, pulse);
    case "cube":
      return cube(rect, aspect);
  }
}

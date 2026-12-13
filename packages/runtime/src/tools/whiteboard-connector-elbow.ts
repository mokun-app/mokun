/**
 * Orthogonal (elbow) connector routes. Each case lists its candidate routes
 * in order of preference — a direct bend first, then detours on lanes around
 * the ends — and the first one that clears the end boxes wins. So a route
 * never cuts through the items it joins, and a U-turn stays a U-turn.
 * Browser-safe.
 */

import { distance, type Point, type Rect } from "./whiteboard-geometry.js";

/**
 * Straight run out of / into a box before an elbow turns.
 * @provenance design
 */
export const ELBOW_STUB = 22;

const add = (a: Point, b: Point): Point => ({ x: a.x + b.x, y: a.y + b.y });
const scale = (a: Point, k: number): Point => ({ x: a.x * k, y: a.y * k });

/**
 * Drop repeated points and the middle of straight runs — only when the run
 * keeps its direction: a point where the line doubles back is a real turn.
 */
export function simplify(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const point of points) {
    const last = out[out.length - 1];
    if (last && distance(last, point) < 0.5) continue;
    const before = out[out.length - 2];
    if (before && last) {
      const ax = last.x - before.x;
      const ay = last.y - before.y;
      const bx = point.x - last.x;
      const by = point.y - last.y;
      if (Math.abs(ax * by - ay * bx) < 0.5 && ax * bx + ay * by > 0) out.pop();
    }
    out.push(point);
  }
  return out;
}

/** The segment a→b passes through the rect's interior (shrunk by 1px, so touching an edge is fine). */
function crosses(a: Point, b: Point, rect: Rect): boolean {
  const x0 = rect.x + 1;
  const y0 = rect.y + 1;
  const x1 = rect.x + rect.width - 1;
  const y1 = rect.y + rect.height - 1;
  if (x1 <= x0 || y1 <= y0) return false;
  // Liang–Barsky clip of the segment against the shrunk rect.
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const [p, q] of [
    [-dx, a.x - x0],
    [dx, x1 - a.x],
    [-dy, a.y - y0],
    [dy, y1 - a.y]
  ] as const) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const r = q / p;
    if (p < 0) t0 = Math.max(t0, r);
    else t1 = Math.min(t1, r);
    if (t0 > t1) return false;
  }
  return t1 - t0 > 1e-6;
}

function collisions(route: Point[], clear: ReadonlyArray<Rect>): number {
  let count = 0;
  for (let index = 1; index < route.length; index += 1) {
    for (const rect of clear) if (crosses(route[index - 1]!, route[index]!, rect)) count += 1;
  }
  return count;
}

/** The first candidate that clears every box, else the one crossing the fewest. */
function pick(candidates: Point[][], clear: ReadonlyArray<Rect>): Point[] {
  let best: { route: Point[]; hits: number } | undefined;
  for (const route of candidates) {
    const hits = clear.length > 0 ? collisions(route, clear) : 0;
    if (hits === 0) return route;
    if (!best || hits < best.hits) best = { route, hits };
  }
  return best!.route;
}

/** Lanes on one axis: the preferred coordinate, then just past every box on either side. */
function lanes(
  preferred: number,
  clear: ReadonlyArray<Rect>,
  axis: "x" | "y",
  stub: number
): number[] {
  if (clear.length === 0) return [preferred];
  const low = Math.min(...clear.map((rect) => (axis === "x" ? rect.x : rect.y))) - stub;
  const high =
    Math.max(...clear.map((rect) => (axis === "x" ? rect.x + rect.width : rect.y + rect.height))) +
    stub;
  return [
    preferred,
    ...[low, high].sort((a, b) => Math.abs(a - preferred) - Math.abs(b - preferred))
  ];
}

/**
 * Orthogonal route from `s` (leaving along `dS`) to `e` (arriving along
 * `dE`): one bend when the ends already face each other, otherwise out on a
 * short stub, across on a lane that clears `clear` (the end boxes), and in.
 */
export function elbowPoints(
  s: Point,
  dS: Point,
  e: Point,
  dE: Point,
  stub = ELBOW_STUB,
  clear: ReadonlyArray<Rect> = []
): Point[] {
  const p1 = add(s, scale(dS, stub));
  const p2 = add(e, scale(dE, -stub));
  const horizontalStart = dS.x !== 0;
  const horizontalEnd = dE.x !== 0;
  const candidates: Point[][] = [];
  if (horizontalStart && horizontalEnd) {
    for (const mx of [(p1.x + p2.x) / 2, p1.x, p2.x]) {
      if ((mx - p1.x) * dS.x >= -0.01 && (p2.x - mx) * dE.x >= -0.01)
        candidates.push([s, { x: mx, y: s.y }, { x: mx, y: e.y }, e]);
    }
    // Ends too close for two stubs that still face each other: bend halfway.
    const half = (s.x + e.x) / 2;
    if ((half - s.x) * dS.x > 0 && (e.x - half) * dE.x > 0)
      candidates.push([s, { x: half, y: s.y }, { x: half, y: e.y }, e]);
    for (const my of lanes((p1.y + p2.y) / 2, clear, "y", stub))
      candidates.push([s, p1, { x: p1.x, y: my }, { x: p2.x, y: my }, p2, e]);
  } else if (!horizontalStart && !horizontalEnd) {
    for (const my of [(p1.y + p2.y) / 2, p1.y, p2.y]) {
      if ((my - p1.y) * dS.y >= -0.01 && (p2.y - my) * dE.y >= -0.01)
        candidates.push([s, { x: s.x, y: my }, { x: e.x, y: my }, e]);
    }
    const half = (s.y + e.y) / 2;
    if ((half - s.y) * dS.y > 0 && (e.y - half) * dE.y > 0)
      candidates.push([s, { x: s.x, y: half }, { x: e.x, y: half }, e]);
    for (const mx of lanes((p1.x + p2.x) / 2, clear, "x", stub))
      candidates.push([s, p1, { x: mx, y: p1.y }, { x: mx, y: p2.y }, p2, e]);
  } else if (horizontalStart) {
    const corner = { x: e.x, y: s.y };
    if ((corner.x - s.x) * dS.x > 0 && (e.y - corner.y) * dE.y > 0) candidates.push([s, corner, e]);
    candidates.push([s, p1, { x: p1.x, y: p2.y }, p2, e]);
    for (const my of lanes(p2.y, clear, "y", stub).slice(1))
      candidates.push([s, p1, { x: p1.x, y: my }, { x: p2.x, y: my }, p2, e]);
  } else {
    const corner = { x: s.x, y: e.y };
    if ((corner.y - s.y) * dS.y > 0 && (e.x - corner.x) * dE.x > 0) candidates.push([s, corner, e]);
    candidates.push([s, p1, { x: p2.x, y: p1.y }, p2, e]);
    for (const mx of lanes(p2.x, clear, "x", stub).slice(1))
      candidates.push([s, p1, { x: mx, y: p1.y }, { x: mx, y: p2.y }, p2, e]);
  }
  return simplify(pick(candidates, clear));
}

/**
 * One leg to a bend point, leaving along `direction`: turn once at the
 * corner, or — when that cuts through an end box — step out and go around
 * on a lane. A bend point (not the start) may also turn first.
 */
function legTo(
  current: Point,
  direction: Point,
  point: Point,
  free: boolean,
  clear: ReadonlyArray<Rect>
): Point[] {
  const horizontal = direction.x !== 0;
  const candidates: Point[][] = [
    [current, horizontal ? { x: point.x, y: current.y } : { x: current.x, y: point.y }, point]
  ];
  if (free)
    candidates.push([
      current,
      horizontal ? { x: current.x, y: point.y } : { x: point.x, y: current.y },
      point
    ]);
  const out = add(current, scale(direction, ELBOW_STUB));
  for (const lane of lanes(
    horizontal ? point.y : point.x,
    clear,
    horizontal ? "y" : "x",
    ELBOW_STUB
  ).slice(1)) {
    candidates.push(
      horizontal
        ? [current, out, { x: out.x, y: lane }, { x: point.x, y: lane }, point]
        : [current, out, { x: lane, y: out.y }, { x: lane, y: point.y }, point]
    );
  }
  return pick(candidates, clear);
}

/** Orthogonal route through bend points: every leg clears the end boxes, the last enters along `dE`. */
export function elbowThrough(
  start: Point,
  dS: Point,
  waypoints: Point[],
  end: Point,
  dE: Point,
  clear: ReadonlyArray<Rect> = []
): Point[] {
  const route: Point[] = [start];
  let current = start;
  let direction = dS;
  for (const [index, point] of waypoints.entries()) {
    const leg = legTo(current, direction, point, index > 0, clear);
    route.push(...leg.slice(1));
    const before = leg[leg.length - 2]!;
    const dx = point.x - before.x;
    const dy = point.y - before.y;
    if (Math.abs(dx) > 1e-6 || Math.abs(dy) > 1e-6) {
      direction =
        Math.abs(dx) >= Math.abs(dy) ? { x: Math.sign(dx), y: 0 } : { x: 0, y: Math.sign(dy) };
    }
    current = point;
  }
  route.push(...elbowPoints(current, direction, end, dE, ELBOW_STUB, clear).slice(1));
  return simplify(route);
}

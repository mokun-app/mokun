import { describe, expect, it } from "vitest";

import { facingSides, sideAnchor } from "./whiteboard-connector-ends.js";
import { simplify } from "./whiteboard-connector-elbow.js";
import { connectorGeometry, connectorLayout } from "./whiteboard-connector-route.js";
import { boardBounds } from "./whiteboard-bounds.js";
import { toElementSpace, type Point, type Rect } from "./whiteboard-geometry.js";
import { normalizeWhiteboardSpec } from "./whiteboard-spec.js";

const A: Rect = { x: 0, y: 0, width: 100, height: 100 };

function inside(point: Point, rect: Rect): boolean {
  return (
    point.x > rect.x + 1 &&
    point.x < rect.x + rect.width - 1 &&
    point.y > rect.y + 1 &&
    point.y < rect.y + rect.height - 1
  );
}

/** Any sampled point of the drawn line strictly inside the rect. */
function cuts(path: Point[], rect: Rect): boolean {
  for (let index = 1; index < path.length; index += 1) {
    const a = path[index - 1]!;
    const b = path[index]!;
    for (let step = 0; step <= 20; step += 1) {
      if (inside({ x: a.x + ((b.x - a.x) * step) / 20, y: a.y + ((b.y - a.y) * step) / 20 }, rect))
        return true;
    }
  }
  return false;
}

describe("connector router", () => {
  it("keeps a U-turn instead of flattening it into a line", () => {
    expect(
      simplify([
        { x: 0, y: 0 },
        { x: 100, y: 0 },
        { x: 50, y: 0 }
      ])
    ).toHaveLength(3);
    expect(
      simplify([
        { x: 0, y: 0 },
        { x: 50, y: 0 },
        { x: 100, y: 0 }
      ])
    ).toHaveLength(2);
  });

  it("an elbow through a bend point behind the target passes the bend and goes around the target", () => {
    const B = { x: 300, y: 0, width: 100, height: 100 };
    const geometry = connectorGeometry(A, B, { shape: "elbow", waypoints: [{ x: 500, y: 50 }] });
    expect(geometry.path.some((point) => point.x >= 499)).toBe(true);
    expect(cuts(geometry.path, B)).toBe(false);
    expect(cuts(geometry.path, A)).toBe(false);
  });

  it("pinned sides that face away detour around both boxes", () => {
    const below = { x: 0, y: 300, width: 100, height: 100 };
    const right = { x: 300, y: 0, width: 100, height: 100 };
    for (const [to, options] of [
      [below, { fromSide: "top", toSide: "bottom" }],
      [right, { fromSide: "left", toSide: "left" }],
      [right, { fromSide: "right", toSide: "right" }]
    ] as const) {
      const geometry = connectorGeometry(A, to, { shape: "elbow", ...options });
      expect(cuts(geometry.path, A)).toBe(false);
      expect(cuts(geometry.path, to)).toBe(false);
    }
  });

  it("a short gap never turns the line back into its source", () => {
    for (const shape of ["straight", "elbow", "curved"] as const) {
      const geometry = connectorGeometry(A, { x: 110, y: 0, width: 100, height: 100 }, { shape });
      for (const point of [...geometry.path, geometry.start, geometry.end])
        expect(point.x).toBeGreaterThanOrEqual(100);
      expect(geometry.end.x).toBeLessThanOrEqual(110);
    }
  });

  it("a bend point on the tip does not drag the line past it", () => {
    const geometry = connectorGeometry(
      A,
      { x: 300, y: 0, width: 100, height: 100 },
      { shape: "straight", waypoints: [{ x: 296, y: 50 }] }
    );
    for (const point of geometry.path) expect(point.x).toBeLessThanOrEqual(geometry.end.x + 0.01);
  });

  it("attaches to the drawn outline of a turned shape", () => {
    const box = { x: 0, y: 0, width: 200, height: 50, rotation: 30 };
    const anchor = sideAnchor(box, "right");
    const local = toElementSpace(box, 30, anchor);
    expect(local.x).toBeCloseTo(200, 3);
    expect(local.y).toBeCloseTo(25, 3);
  });

  it("attaches to the rim of a circle and the slope of a triangle", () => {
    const circle = { x: 0, y: 0, width: 200, height: 200, shape: "ellipse" as const };
    const geometry = connectorGeometry(
      circle,
      { x: 400, y: 400, width: 0, height: 0 },
      { shape: "straight" }
    );
    expect(Math.hypot(geometry.start.x - 100, geometry.start.y - 100)).toBeLessThan(106);
    const triangle = { x: 400, y: 0, width: 200, height: 200, shape: "triangle" as const };
    // The right side's anchor is on the slope (x = 550 at mid height), not the box edge at 600.
    expect(sideAnchor(triangle, "right").x).toBeCloseTo(550, 3);
    // A rect keeps its side midpoints.
    expect(sideAnchor(A, "right")).toEqual({ x: 100, y: 50 });
  });

  it("a frame to its own item stays inside the frame and enters the nearest side", () => {
    const frame = { x: 0, y: 0, width: 600, height: 400 };
    const child = { x: 80, y: 150, width: 100, height: 100 };
    expect(facingSides(frame, child)).toEqual(["left", "left"]);
    for (const shape of ["elbow", "curved", "straight"] as const) {
      const geometry = connectorGeometry(frame, child, { shape });
      expect(cuts(geometry.path, child)).toBe(false);
      for (const point of geometry.path) expect(point.x).toBeGreaterThanOrEqual(0);
    }
  });

  it("stored connectors route against the item's own turn and shape", () => {
    const spec = normalizeWhiteboardSpec({
      elements: [
        { id: "a", kind: "shape", shape: "ellipse", x: 0, y: 0, w: 200, h: 200 },
        { id: "b", kind: "shape", shape: "rect", x: 400, y: 0, w: 200, h: 50, rotation: 30 }
      ],
      connectors: [{ id: "c", from: "a", to: "b", shape: "straight" }]
    }).spec;
    const layout = connectorLayout(spec, spec.connectors![0]!)!;
    expect(Math.hypot(layout.start.x - 100, layout.start.y - 100)).toBeLessThan(106);
  });

  it("board bounds hold the whole route, bends included", () => {
    const spec = normalizeWhiteboardSpec({
      elements: [
        { id: "a", kind: "sticky", content: "A", x: 0, y: 0, w: 100, h: 100 },
        { id: "b", kind: "sticky", content: "B", x: 300, y: 0, w: 100, h: 100 }
      ],
      connectors: [
        { id: "c", from: "a", to: "b", shape: "elbow", waypoints: [{ x: 200, y: -400 }] }
      ]
    }).spec;
    expect(boardBounds(spec)!.y).toBeLessThanOrEqual(-400);
  });
});

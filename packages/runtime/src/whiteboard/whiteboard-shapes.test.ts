import { describe, expect, it } from "vitest";

import { connectorGeometry, elbowPoints, facingSides } from "./whiteboard-connector-route.js";
import { readShapeKind, shapePath, shapeTextBox, WHITEBOARD_SHAPES } from "./whiteboard-shapes.js";

describe("shape catalog", () => {
  it("draws every shape inside its box with finite coordinates", () => {
    for (const shape of WHITEBOARD_SHAPES) {
      const d = shapePath(shape, 200, 120, 2);
      expect(d.startsWith("M")).toBe(true);
      const numbers = (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
      expect(numbers.every(Number.isFinite)).toBe(true);
      const box = shapeTextBox(shape, 200, 120);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(200);
      expect(box.y + box.height).toBeLessThanOrEqual(120);
    }
  });

  it("reads the names people and models use", () => {
    expect(readShapeKind("circle")).toBe("ellipse");
    expect(readShapeKind("Rhombus")).toBe("diamond");
    expect(readShapeKind("database")).toBe("cylinder");
    expect(readShapeKind("speech bubble")).toBe("callout");
    expect(readShapeKind("cloud9")).toBeUndefined();
  });
});

describe("connector router", () => {
  const left = { x: 0, y: 0, width: 100, height: 100 };
  const right = { x: 300, y: 200, width: 100, height: 100 };
  const below = { x: 20, y: 400, width: 100, height: 60 };

  it("picks the facing sides by the wider gap", () => {
    expect(facingSides(left, right)).toEqual(["right", "left"]);
    expect(facingSides(left, below)).toEqual(["bottom", "top"]);
    expect(facingSides(right, left)).toEqual(["left", "right"]);
  });

  it("routes elbows with axis-aligned segments only", () => {
    for (const [fromSide, toSide] of [
      ["right", "left"],
      ["bottom", "top"],
      ["right", "top"],
      ["top", "top"],
      ["left", "left"]
    ] as const) {
      const route = connectorGeometry(left, right, {
        shape: "elbow",
        fromSide,
        toSide,
        style: "line"
      });
      const points = route.points.slice(1, -1);
      for (let index = 1; index < points.length; index += 1) {
        const a = points[index - 1]!;
        const b = points[index]!;
        expect(Math.abs(a.x - b.x) < 0.01 || Math.abs(a.y - b.y) < 0.01).toBe(true);
      }
    }
    expect(
      elbowPoints({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 100, y: 50 }, { x: 1, y: 0 })
    ).toHaveLength(4);
  });

  it("puts tips just outside both boxes and one head per arrow end", () => {
    const curved = connectorGeometry(left, right);
    expect(curved.d.startsWith("M") && curved.d.includes(" C ")).toBe(true);
    expect(curved.start.x).toBeGreaterThan(100);
    expect(curved.end.x).toBeLessThan(300);
    expect(curved.heads).toHaveLength(1);
    expect(connectorGeometry(left, right, { style: "both" }).heads).toHaveLength(2);
    expect(connectorGeometry(left, right, { style: "line" }).heads).toHaveLength(0);
    expect(connectorGeometry(left, right, { shape: "straight" }).d).toMatch(
      /^M [\d.]+ [\d.]+ L [\d.]+ [\d.]+$/
    );
  });
});

describe("connector bends and labels", () => {
  const from = { x: 0, y: 0, width: 100, height: 100 };
  const to = { x: 600, y: 0, width: 100, height: 100 };
  const bends = [{ x: 300, y: 300 }];

  it("passes every shape through its bend points", async () => {
    const { connectorGeometry: route } = await import("./whiteboard-connector-route.js");
    const distanceToSegment = (
      p: { x: number; y: number },
      a: { x: number; y: number },
      b: { x: number; y: number }
    ) => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const t =
        dx === 0 && dy === 0
          ? 0
          : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
      return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
    };
    for (const shape of ["straight", "curved", "elbow"] as const) {
      const geometry = route(from, to, { shape, waypoints: bends, style: "line" });
      const near = geometry.points.some((point, index) => {
        const next = geometry.points[index + 1];
        return next !== undefined && distanceToSegment(bends[0]!, point, next) < 1;
      });
      expect(near, shape).toBe(true);
    }
  });

  it("places labels along the line and reads a drag back as a fraction", async () => {
    const {
      connectorGeometry: route,
      connectorFractionAt,
      connectorLabelPoint
    } = await import("./whiteboard-connector-route.js");
    const geometry = route(from, to, { shape: "straight", style: "line" });
    const quarter = connectorLabelPoint(geometry, 0.25);
    expect(connectorFractionAt(geometry, { x: quarter.x, y: quarter.y + 20 })).toBeCloseTo(0.25, 2);
  });
});

/**
 * Whiteboard shape catalog — the one owner of "what does a shape look like":
 * its outline path, where its text sits, its label, and the names a model may
 * use for it. The HTML renderer, the PNG/PDF raster, and the editor's shape
 * picker all draw from here. Browser-safe.
 */

export const WHITEBOARD_SHAPES = [
  "rect",
  "roundRect",
  "ellipse",
  "triangle",
  "diamond",
  "parallelogram",
  "hexagon",
  "star",
  "cylinder",
  "callout",
  "blockArrow",
  "line"
] as const;

export type WhiteboardShapeKind = (typeof WHITEBOARD_SHAPES)[number];

export const WHITEBOARD_SHAPE_LABELS: Record<WhiteboardShapeKind, string> = {
  rect: "Rectangle",
  roundRect: "Rounded rectangle",
  ellipse: "Circle",
  triangle: "Triangle",
  diamond: "Diamond",
  parallelogram: "Parallelogram",
  hexagon: "Hexagon",
  star: "Star",
  cylinder: "Cylinder",
  callout: "Speech bubble",
  blockArrow: "Block arrow",
  line: "Line"
};

const ALIASES: Record<string, WhiteboardShapeKind> = {
  rectangle: "rect",
  square: "rect",
  box: "rect",
  rounded: "roundRect",
  roundedrect: "roundRect",
  roundrect: "roundRect",
  circle: "ellipse",
  oval: "ellipse",
  rhombus: "diamond",
  decision: "diamond",
  database: "cylinder",
  db: "cylinder",
  bubble: "callout",
  speech: "callout",
  speechbubble: "callout",
  arrow: "blockArrow",
  blockarrow: "blockArrow",
  input: "parallelogram"
};

/** Shape name (or a common synonym) → catalog kind; unknown → undefined. */
export function readShapeKind(value: unknown): WhiteboardShapeKind | undefined {
  if (typeof value !== "string") return undefined;
  const key = value.trim();
  if ((WHITEBOARD_SHAPES as ReadonlyArray<string>).includes(key)) return key as WhiteboardShapeKind;
  return ALIASES[key.toLowerCase().replace(/[\s_-]+/g, "")];
}

/** Shapes that are drawn as an outline path (everything but a line holds text). */
export function shapeHoldsText(shape: WhiteboardShapeKind): boolean {
  return shape !== "line";
}

function n(value: number): number {
  return Math.round(value * 100) / 100;
}

/** The speech bubble: a rounded body with a tail to the bottom left. */
function calloutPath(l: number, t: number, r: number, b: number, w: number, h: number): string {
  const body = t + h * 0.8;
  const k = Math.max(0, Math.min(12, w / 4, (body - t) / 3));
  return (
    `M ${n(l + k)} ${n(t)} H ${n(r - k)} Q ${n(r)} ${n(t)} ${n(r)} ${n(t + k)} V ${n(body - k)} Q ${n(r)} ${n(body)} ${n(r - k)} ${n(body)} ` +
    `H ${n(l + w * 0.36)} L ${n(l + w * 0.16)} ${n(b)} L ${n(l + w * 0.2)} ${n(body)} ` +
    `H ${n(l + k)} Q ${n(l)} ${n(body)} ${n(l)} ${n(body - k)} V ${n(t + k)} Q ${n(l)} ${n(t)} ${n(l + k)} ${n(t)} Z`
  );
}

/**
 * Outline in box-local pixels (0,0 = box top-left), inset by half the stroke
 * so the border stays inside the box. `radius` applies to roundRect.
 */
export function shapePath(
  shape: WhiteboardShapeKind,
  width: number,
  height: number,
  strokeWidth = 0,
  radius = 12
): string {
  const s = Math.min(strokeWidth / 2, width / 4, height / 4);
  const l = s;
  const t = s;
  const r = width - s;
  const b = height - s;
  const w = r - l;
  const h = b - t;
  const cx = l + w / 2;
  const cy = t + h / 2;
  switch (shape) {
    case "rect":
      return `M ${n(l)} ${n(t)} H ${n(r)} V ${n(b)} H ${n(l)} Z`;
    case "roundRect": {
      const k = Math.max(0, Math.min(radius, w / 2, h / 2));
      return (
        `M ${n(l + k)} ${n(t)} H ${n(r - k)} Q ${n(r)} ${n(t)} ${n(r)} ${n(t + k)} V ${n(b - k)} ` +
        `Q ${n(r)} ${n(b)} ${n(r - k)} ${n(b)} H ${n(l + k)} Q ${n(l)} ${n(b)} ${n(l)} ${n(b - k)} V ${n(t + k)} Q ${n(l)} ${n(t)} ${n(l + k)} ${n(t)} Z`
      );
    }
    case "ellipse":
      return `M ${n(l)} ${n(cy)} A ${n(w / 2)} ${n(h / 2)} 0 1 0 ${n(r)} ${n(cy)} A ${n(w / 2)} ${n(h / 2)} 0 1 0 ${n(l)} ${n(cy)} Z`;
    case "triangle":
      return `M ${n(cx)} ${n(t)} L ${n(r)} ${n(b)} L ${n(l)} ${n(b)} Z`;
    case "diamond":
      return `M ${n(cx)} ${n(t)} L ${n(r)} ${n(cy)} L ${n(cx)} ${n(b)} L ${n(l)} ${n(cy)} Z`;
    case "parallelogram": {
      const k = Math.min(w * 0.22, h * 0.6);
      return `M ${n(l + k)} ${n(t)} L ${n(r)} ${n(t)} L ${n(r - k)} ${n(b)} L ${n(l)} ${n(b)} Z`;
    }
    case "hexagon": {
      const k = Math.min(w * 0.25, h * 0.5);
      return `M ${n(l + k)} ${n(t)} L ${n(r - k)} ${n(t)} L ${n(r)} ${n(cy)} L ${n(r - k)} ${n(b)} L ${n(l + k)} ${n(b)} L ${n(l)} ${n(cy)} Z`;
    }
    case "star": {
      const points: string[] = [];
      for (let index = 0; index < 10; index += 1) {
        const angle = -Math.PI / 2 + (index * Math.PI) / 5;
        const k = index % 2 === 0 ? 1 : 0.46;
        points.push(
          `${n(cx + Math.cos(angle) * (w / 2) * k)} ${n(cy + Math.sin(angle) * (h / 2) * k)}`
        );
      }
      return `M ${points.join(" L ")} Z`;
    }
    case "cylinder": {
      const ry = Math.min(h * 0.14, 26);
      const rx = w / 2;
      return (
        `M ${n(l)} ${n(t + ry)} V ${n(b - ry)} A ${n(rx)} ${n(ry)} 0 0 0 ${n(r)} ${n(b - ry)} V ${n(t + ry)} ` +
        `A ${n(rx)} ${n(ry)} 0 0 0 ${n(l)} ${n(t + ry)} Z ` +
        `M ${n(l)} ${n(t + ry)} A ${n(rx)} ${n(ry)} 0 0 0 ${n(r)} ${n(t + ry)}`
      );
    }
    case "callout":
      return calloutPath(l, t, r, b, w, h);
    case "blockArrow": {
      const head = Math.min(w * 0.4, h);
      const shaftTop = t + h * 0.25;
      const shaftBottom = t + h * 0.75;
      return (
        `M ${n(l)} ${n(shaftTop)} H ${n(r - head)} V ${n(t)} L ${n(r)} ${n(cy)} L ${n(r - head)} ${n(b)} ` +
        `V ${n(shaftBottom)} H ${n(l)} Z`
      );
    }
    case "line":
      return width >= height
        ? `M 0 ${n(height / 2)} L ${n(width)} ${n(height / 2)}`
        : `M ${n(width / 2)} 0 L ${n(width / 2)} ${n(height)}`;
  }
}

export interface ShapeTextBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Where a shape's text fits (box-local pixels), clear of slanted or curved edges. */
export function shapeTextBox(
  shape: WhiteboardShapeKind,
  width: number,
  height: number
): ShapeTextBox {
  const frac = (x: number, y: number, w: number, h: number): ShapeTextBox => ({
    x: width * x,
    y: height * y,
    width: width * w,
    height: height * h
  });
  switch (shape) {
    case "ellipse":
      return frac(0.15, 0.15, 0.7, 0.7);
    case "triangle":
      return frac(0.22, 0.45, 0.56, 0.5);
    case "diamond":
      return frac(0.22, 0.22, 0.56, 0.56);
    case "parallelogram":
      return frac(0.2, 0.08, 0.6, 0.84);
    case "hexagon":
      return frac(0.18, 0.08, 0.64, 0.84);
    case "star":
      return frac(0.3, 0.36, 0.4, 0.38);
    case "cylinder": {
      const ry = Math.min(height * 0.14, 26);
      return {
        x: width * 0.08,
        y: ry * 2 + 4,
        width: width * 0.84,
        height: Math.max(0, height - ry * 3 - 8)
      };
    }
    case "callout":
      return frac(0.06, 0.04, 0.88, 0.72);
    case "blockArrow":
      return {
        x: width * 0.06,
        y: height * 0.27,
        width: width - Math.min(width * 0.4, height) - width * 0.02,
        height: height * 0.46
      };
    default:
      return { x: 8, y: 6, width: Math.max(0, width - 16), height: Math.max(0, height - 12) };
  }
}

function calloutOutline(width: number, height: number): Array<{ x: number; y: number }> {
  const body = height * 0.8;
  return [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: body },
    { x: width * 0.36, y: body },
    { x: width * 0.16, y: height },
    { x: width * 0.2, y: body },
    { x: 0, y: body }
  ];
}

function blockArrowOutline(width: number, height: number): Array<{ x: number; y: number }> {
  const head = Math.min(width * 0.4, height);
  return [
    { x: 0, y: height * 0.25 },
    { x: width - head, y: height * 0.25 },
    { x: width - head, y: 0 },
    { x: width, y: height / 2 },
    { x: width - head, y: height },
    { x: width - head, y: height * 0.75 },
    { x: 0, y: height * 0.75 }
  ];
}

/**
 * The outline as a polygon in box-local pixels (curves sampled) — what a
 * connector end touches. A roundRect, cylinder, and line attach at their box.
 */
export function shapeOutline(
  shape: WhiteboardShapeKind,
  width: number,
  height: number
): Array<{ x: number; y: number }> {
  const cx = width / 2;
  const cy = height / 2;
  const box = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height }
  ];
  switch (shape) {
    case "ellipse":
      return Array.from({ length: 48 }, (_, index) => {
        const angle = (index / 48) * Math.PI * 2;
        return { x: cx + Math.cos(angle) * cx, y: cy + Math.sin(angle) * cy };
      });
    case "triangle":
      return [
        { x: cx, y: 0 },
        { x: width, y: height },
        { x: 0, y: height }
      ];
    case "diamond":
      return [
        { x: cx, y: 0 },
        { x: width, y: cy },
        { x: cx, y: height },
        { x: 0, y: cy }
      ];
    case "parallelogram": {
      const k = Math.min(width * 0.22, height * 0.6);
      return [
        { x: k, y: 0 },
        { x: width, y: 0 },
        { x: width - k, y: height },
        { x: 0, y: height }
      ];
    }
    case "hexagon": {
      const k = Math.min(width * 0.25, height * 0.5);
      return [
        { x: k, y: 0 },
        { x: width - k, y: 0 },
        { x: width, y: cy },
        { x: width - k, y: height },
        { x: k, y: height },
        { x: 0, y: cy }
      ];
    }
    case "star":
      return Array.from({ length: 10 }, (_, index) => {
        const angle = -Math.PI / 2 + (index * Math.PI) / 5;
        const k = index % 2 === 0 ? 1 : 0.46;
        return { x: cx + Math.cos(angle) * cx * k, y: cy + Math.sin(angle) * cy * k };
      });
    case "callout":
      return calloutOutline(width, height);
    case "blockArrow":
      return blockArrowOutline(width, height);
    default:
      return box;
  }
}

/**
 * Where a ray from the box center along (dx, dy) leaves the outline, in
 * box-local pixels — the first crossing, so concave outlines (a star) work.
 */
export function shapeOutlineHit(
  shape: WhiteboardShapeKind,
  width: number,
  height: number,
  dx: number,
  dy: number
): { x: number; y: number } {
  const cx = width / 2;
  const cy = height / 2;
  const polygon = shapeOutline(shape, width, height);
  let best = Number.POSITIVE_INFINITY;
  for (let index = 0; index < polygon.length; index += 1) {
    const a = polygon[index]!;
    const b = polygon[(index + 1) % polygon.length]!;
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const denominator = dx * ey - dy * ex;
    if (Math.abs(denominator) < 1e-9) continue;
    // center + t·d = a + u·e
    const t = ((a.x - cx) * ey - (a.y - cy) * ex) / denominator;
    const u = ((a.x - cx) * dy - (a.y - cy) * dx) / denominator;
    if (t > 1e-9 && u >= -1e-9 && u <= 1 + 1e-9) best = Math.min(best, t);
  }
  return Number.isFinite(best) ? { x: cx + dx * best, y: cy + dy * best } : { x: cx, y: cy };
}

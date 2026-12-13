import { fmt } from "./units.js";

/**
 * SVG path data written from DrawingML path commands. Coordinates arrive in
 * the path's own space and leave scaled into the shape's pixels; an `arcTo`
 * becomes SVG arcs through the ellipse's parametric angle.
 */

export interface Point {
  x: number;
  y: number;
}

const rad = (degrees: number): number => (degrees * Math.PI) / 180;

/**
 * A DrawingML arc angle is the direction of a ray from the center, not the
 * parametric angle of an ellipse; they agree on circles and differ otherwise.
 */
function parametric(wR: number, hR: number, degrees: number): number {
  return Math.atan2(wR * Math.sin(rad(degrees)), hR * Math.cos(rad(degrees)));
}

/** Parametric start angle and signed sweep (radians) of an arc from ray angle `st` through `sw` degrees. */
export function arcSweep(
  wR: number,
  hR: number,
  st: number,
  sw: number
): { start: number; sweep: number } {
  const turns = Math.trunc(sw / 360);
  const rest = sw - turns * 360;
  const start = parametric(wR, hR, st);
  let delta = rest === 0 ? 0 : parametric(wR, hR, st + rest) - start;
  if (rest > 0 && delta < 0) delta += 2 * Math.PI;
  if (rest < 0 && delta > 0) delta -= 2 * Math.PI;
  return { start, sweep: delta + turns * 2 * Math.PI };
}

export class PathBuilder {
  private readonly parts: string[] = [];
  private current: Point = { x: 0, y: 0 };

  constructor(
    private readonly sx = 1,
    private readonly sy = 1
  ) {}

  private at(x: number, y: number): string {
    return `${fmt(x * this.sx)} ${fmt(y * this.sy)}`;
  }

  moveTo(x: number, y: number): this {
    this.parts.push(`M${this.at(x, y)}`);
    this.current = { x, y };
    return this;
  }

  lineTo(x: number, y: number): this {
    this.parts.push(`L${this.at(x, y)}`);
    this.current = { x, y };
    return this;
  }

  cubicTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): this {
    this.parts.push(`C${this.at(x1, y1)} ${this.at(x2, y2)} ${this.at(x, y)}`);
    this.current = { x, y };
    return this;
  }

  quadTo(x1: number, y1: number, x: number, y: number): this {
    this.parts.push(`Q${this.at(x1, y1)} ${this.at(x, y)}`);
    this.current = { x, y };
    return this;
  }

  /** An arc of the ellipse (`wR`, `hR`) that passes through the current point at ray angle `st`. */
  arcTo(wR: number, hR: number, st: number, sw: number): this {
    if (wR <= 0 || hR <= 0 || sw === 0) return this;
    const { start, sweep } = arcSweep(wR, hR, st, sw);
    const center = {
      x: this.current.x - wR * Math.cos(start),
      y: this.current.y - hR * Math.sin(start)
    };
    const pieces = Math.max(1, Math.ceil(Math.abs(sweep) / Math.PI - 1e-9));
    for (let i = 1; i <= pieces; i += 1) {
      const t = start + (sweep * i) / pieces;
      const x = center.x + wR * Math.cos(t);
      const y = center.y + hR * Math.sin(t);
      this.parts.push(
        `A${fmt(wR * this.sx)} ${fmt(hR * this.sy)} 0 0 ${sweep > 0 ? 1 : 0} ${this.at(x, y)}`
      );
      this.current = { x, y };
    }
    return this;
  }

  /** A closed polygon through the points. */
  polygon(points: ReadonlyArray<readonly [number, number]>): this {
    points.forEach(([x, y], index) => (index === 0 ? this.moveTo(x, y) : this.lineTo(x, y)));
    return this.close();
  }

  close(): this {
    this.parts.push("Z");
    return this;
  }

  get position(): Point {
    return this.current;
  }

  toString(): string {
    return this.parts.join("");
  }
}

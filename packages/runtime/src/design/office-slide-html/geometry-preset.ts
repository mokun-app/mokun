import { PathBuilder } from "./path-builder.js";
import { EMPTY, at, attr, childElements, type XmlElement } from "./xml.js";
import { FRACTION_UNIT } from "./units.js";
import { ANGLE_UNIT } from "./units.js";

/**
 * Preset shapes (`a:prstGeom`) that need a path: the formulas of
 * ECMA-376's presetShapeDefinitions for the shapes decks use most. A preset
 * not listed here is the caller's to approximate with the bounding box.
 */

/** One drawn path of a shape; `fill` / `stroke` say which paints reach it. */
export interface ShapePath {
  d: string;
  fill: boolean;
  stroke: boolean;
}

/** Adjust values by name (`adj`, `adj1`, …) with the preset's own defaults. */
export type Adjust = (name: string, fallback: number) => number;

/** The `a:avLst` guides of a `prstGeom` (`val N`) as an adjust lookup. */
export function adjustOf(prstGeom: XmlElement | undefined): Adjust {
  const values = new Map<string, number>();
  for (const gd of childElements(at(prstGeom, "avLst") ?? EMPTY, "gd")) {
    const value = /^val\s+(-?\d+)/.exec(attr(gd, "fmla") ?? "")?.[1];
    const name = attr(gd, "name");
    if (name && value !== undefined) values.set(name, Number(value));
  }
  return (name, fallback) => values.get(name) ?? fallback;
}

type Preset = (w: number, h: number, adj: Adjust) => ShapePath[];

const pin = (low: number, value: number, high: number): number =>
  Math.min(high, Math.max(low, value));
const share = (value: number): number => value / FRACTION_UNIT;
const closed = (build: (p: PathBuilder) => void): ShapePath[] => {
  const path = new PathBuilder();
  build(path);
  return [{ d: path.toString(), fill: true, stroke: true }];
};
const polygon = (points: ReadonlyArray<readonly [number, number]>): ShapePath[] =>
  closed((p) => p.polygon(points));

/** Angles of an arc shape: adjust values in 60000ths of a degree, as degrees. */
const arcAngles = (adj: Adjust, start: number, end: number): { st: number; sw: number } => {
  const st = adj("adj1", start) / ANGLE_UNIT;
  const sw = adj("adj2", end) / ANGLE_UNIT - st;
  return { st, sw: sw < 0 ? sw + 360 : sw };
};

function arrow(
  w: number,
  h: number,
  adj: Adjust,
  direction: "right" | "left" | "up" | "down"
): ShapePath[] {
  const ss = Math.min(w, h);
  const vertical = direction === "up" || direction === "down";
  const along = vertical ? h : w;
  const a1 = pin(0, adj("adj1", 50000), FRACTION_UNIT);
  const a2 = pin(0, adj("adj2", 50000), (FRACTION_UNIT * along) / ss);
  const head = (ss * a2) / FRACTION_UNIT;
  const half = ((vertical ? w : h) * a1) / (2 * FRACTION_UNIT);
  const mid = (vertical ? w : h) / 2;
  const [lo, hi] = [mid - half, mid + half];
  // Points as (along, across) of a right arrow, mapped onto the direction.
  const shape: Array<[number, number]> = [
    [0, lo],
    [along - head, lo],
    [along - head, 0],
    [along, mid],
    [along - head, vertical ? w : h],
    [along - head, hi],
    [0, hi]
  ];
  const map = ([u, v]: [number, number]): [number, number] => {
    if (direction === "right") return [u, v];
    if (direction === "left") return [w - u, v];
    return direction === "down" ? [v, u] : [v, h - u];
  };
  return polygon(shape.map(map));
}

function blockArc(w: number, h: number, adj: Adjust): ShapePath[] {
  const ss = Math.min(w, h);
  const { st, sw } = arcAngles(adj, 10800000, 0);
  const thickness = (ss * pin(0, adj("adj3", 25000), 50000)) / FRACTION_UNIT;
  const [wR, hR] = [w / 2, h / 2];
  return closed((p) => {
    const start = outerPoint(wR, hR, st);
    p.moveTo(w / 2 + start.x, h / 2 + start.y).arcTo(wR, hR, st, sw);
    const inner = outerPoint(wR - thickness, hR - thickness, st + sw);
    p.lineTo(w / 2 + inner.x, h / 2 + inner.y)
      .arcTo(wR - thickness, hR - thickness, st + sw, -sw)
      .close();
  });
}

/** The point of the ellipse (`wR`, `hR`) on the ray at `degrees`, from its center. */
function outerPoint(wR: number, hR: number, degrees: number): { x: number; y: number } {
  const a = (degrees * Math.PI) / 180;
  const t = Math.atan2(wR * Math.sin(a), hR * Math.cos(a));
  return { x: wR * Math.cos(t), y: hR * Math.sin(t) };
}

const DRAWN: Readonly<Record<string, Preset>> = {
  rect: (w, h) =>
    polygon([
      [0, 0],
      [w, 0],
      [w, h],
      [0, h]
    ]),
  roundRect: (w, h, adj) => {
    const r = (Math.min(w, h) * pin(0, adj("adj", 16667), 50000)) / FRACTION_UNIT;
    return closed((p) =>
      p
        .moveTo(r, 0)
        .lineTo(w - r, 0)
        .arcTo(r, r, 270, 90)
        .lineTo(w, h - r)
        .arcTo(r, r, 0, 90)
        .lineTo(r, h)
        .arcTo(r, r, 90, 90)
        .lineTo(0, r)
        .arcTo(r, r, 180, 90)
        .close()
    );
  },
  ellipse: (w, h) =>
    closed((p) =>
      p
        .moveTo(0, h / 2)
        .arcTo(w / 2, h / 2, 180, 360)
        .close()
    ),
  triangle: (w, h, adj) =>
    polygon([
      [0, h],
      [w * share(adj("adj", 50000)), 0],
      [w, h]
    ]),
  rtTriangle: (w, h) =>
    polygon([
      [0, h],
      [0, 0],
      [w, h]
    ]),
  diamond: (w, h) =>
    polygon([
      [0, h / 2],
      [w / 2, 0],
      [w, h / 2],
      [w / 2, h]
    ]),
  parallelogram: (w, h, adj) => {
    const ss = Math.min(w, h);
    const dx = (ss * pin(0, adj("adj", 25000), (FRACTION_UNIT * w) / ss)) / FRACTION_UNIT;
    return polygon([
      [0, h],
      [dx, 0],
      [w, 0],
      [w - dx, h]
    ]);
  },
  trapezoid: (w, h, adj) => {
    const ss = Math.min(w, h);
    const dx = (ss * pin(0, adj("adj", 25000), (50000 * w) / ss)) / FRACTION_UNIT;
    return polygon([
      [0, h],
      [dx, 0],
      [w - dx, 0],
      [w, h]
    ]);
  },
  chevron: (w, h, adj) => {
    const ss = Math.min(w, h);
    const dx = (ss * pin(0, adj("adj", 50000), (FRACTION_UNIT * w) / ss)) / FRACTION_UNIT;
    return polygon([
      [0, 0],
      [w - dx, 0],
      [w, h / 2],
      [w - dx, h],
      [0, h],
      [dx, h / 2]
    ]);
  },
  homePlate: (w, h, adj) => {
    const ss = Math.min(w, h);
    const dx = (ss * pin(0, adj("adj", 50000), (FRACTION_UNIT * w) / ss)) / FRACTION_UNIT;
    return polygon([
      [0, 0],
      [w - dx, 0],
      [w, h / 2],
      [w - dx, h],
      [0, h]
    ]);
  },
  hexagon: (w, h, adj) => {
    const ss = Math.min(w, h);
    const dx = (ss * pin(0, adj("adj", 25000), (50000 * w) / ss)) / FRACTION_UNIT;
    return polygon([
      [0, h / 2],
      [dx, 0],
      [w - dx, 0],
      [w, h / 2],
      [w - dx, h],
      [dx, h]
    ]);
  },
  octagon: (w, h, adj) => {
    const ss = Math.min(w, h);
    const d = (ss * pin(0, adj("adj", 29289), 50000)) / FRACTION_UNIT;
    return polygon([
      [0, d],
      [d, 0],
      [w - d, 0],
      [w, d],
      [w, h - d],
      [w - d, h],
      [d, h],
      [0, h - d]
    ]);
  },
  plus: (w, h, adj) => {
    const d = (Math.min(w, h) * pin(0, adj("adj", 25000), 50000)) / FRACTION_UNIT;
    return polygon([
      [0, d],
      [d, d],
      [d, 0],
      [w - d, 0],
      [w - d, d],
      [w, d],
      [w, h - d],
      [w - d, h - d],
      [w - d, h],
      [d, h],
      [d, h - d],
      [0, h - d]
    ]);
  },
  rightArrow: (w, h, adj) => arrow(w, h, adj, "right"),
  leftArrow: (w, h, adj) => arrow(w, h, adj, "left"),
  upArrow: (w, h, adj) => arrow(w, h, adj, "up"),
  downArrow: (w, h, adj) => arrow(w, h, adj, "down"),
  line: (w, h) => [
    { d: new PathBuilder().moveTo(0, 0).lineTo(w, h).toString(), fill: false, stroke: true }
  ],
  bentConnector2: (w, h) => [
    {
      d: new PathBuilder().moveTo(0, 0).lineTo(w, 0).lineTo(w, h).toString(),
      fill: false,
      stroke: true
    }
  ],
  bentConnector3: (w, h, adj) => {
    const x = (w * adj("adj1", 50000)) / FRACTION_UNIT;
    return [
      {
        d: new PathBuilder().moveTo(0, 0).lineTo(x, 0).lineTo(x, h).lineTo(w, h).toString(),
        fill: false,
        stroke: true
      }
    ];
  },
  arc: (w, h, adj) => {
    const { st, sw } = arcAngles(adj, 16200000, 0);
    const start = outerPoint(w / 2, h / 2, st);
    const from = new PathBuilder()
      .moveTo(w / 2 + start.x, h / 2 + start.y)
      .arcTo(w / 2, h / 2, st, sw);
    const wedge = new PathBuilder()
      .moveTo(w / 2 + start.x, h / 2 + start.y)
      .arcTo(w / 2, h / 2, st, sw)
      .lineTo(w / 2, h / 2)
      .close();
    return [
      { d: wedge.toString(), fill: true, stroke: false },
      { d: from.toString(), fill: false, stroke: true }
    ];
  },
  pie: (w, h, adj) => {
    const { st, sw } = arcAngles(adj, 0, 16200000);
    const start = outerPoint(w / 2, h / 2, st);
    return closed((p) =>
      p
        .moveTo(w / 2 + start.x, h / 2 + start.y)
        .arcTo(w / 2, h / 2, st, sw)
        .lineTo(w / 2, h / 2)
        .close()
    );
  },
  blockArc,
  donut: (w, h, adj) => {
    const d = (Math.min(w, h) * pin(0, adj("adj", 25000), 50000)) / FRACTION_UNIT;
    return closed((p) =>
      p
        .moveTo(0, h / 2)
        .arcTo(w / 2, h / 2, 180, 360)
        .close()
        .moveTo(d, h / 2)
        .arcTo(w / 2 - d, h / 2 - d, 180, -360)
        .close()
    );
  }
};
const PRESETS: Readonly<Record<string, Preset>> = {
  ...DRAWN,
  straightConnector1: DRAWN.line!,
  flowChartProcess: DRAWN.rect!
};

/** The paths of a preset in a `w` × `h` pixel box, or undefined for a preset this module does not draw. */
export function presetPaths(
  name: string,
  w: number,
  h: number,
  adj: Adjust
): ShapePath[] | undefined {
  return PRESETS[name]?.(w, h, adj);
}

/** The corner radius in pixels of a `roundRect` of this box. */
export function roundRectRadius(w: number, h: number, adj: Adjust): number {
  return (Math.min(w, h) * pin(0, adj("adj", 16667), 50000)) / FRACTION_UNIT;
}

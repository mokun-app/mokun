/**
 * Rescales a slide's XML from the generated deck's slide size to the template's.
 * Stretch (the chat creators) scales each axis by its own ratio. Fit scales both
 * by the smaller ratio and centres the slide in the template's frame, so a
 * picture keeps its proportions; sizes that are not geometry (type size, line
 * width, insets, table rows and columns) follow the same ratio.
 */

export interface SlideFrame {
  cx: number;
  cy: number;
}

/** Attributes that hold an extent, by element: they scale with the slide in fit mode. */
const EXTENT_ATTRIBUTES: Readonly<Record<string, readonly string[]>> = {
  "a:rPr": ["sz"],
  "a:defRPr": ["sz"],
  "a:endParaRPr": ["sz"],
  "a:ln": ["w"],
  "a:gridCol": ["w"],
  "a:tr": ["h"],
  "a:bodyPr": ["lIns", "tIns", "rIns", "bIns"],
  "a:pPr": ["marL", "marR", "indent"],
  "a:tcPr": ["marL", "marR", "marT", "marB"],
  "a:spcPts": ["val"]
};

/**
 * Ratio difference under which two sizes count as equal (sub-pixel at slide scale).
 * @provenance design
 */
const NEAR_ONE = 0.001;
const near = (value: number, target: number): boolean => Math.abs(value - target) < NEAR_ONE;

function scaleExtents(xml: string, factor: number): string {
  return xml.replace(/<(a:\w+)\b([^>]*)>/g, (tag, name: string, rest: string) => {
    const attributes = EXTENT_ATTRIBUTES[name];
    if (!attributes) return tag;
    const scaled = rest.replace(/\s(\w+)="(-?\d+)"/g, (whole, key: string, value: string) =>
      attributes.includes(key) ? ` ${key}="${Math.round(Number(value) * factor)}"` : whole
    );
    return `<${name}${scaled}>`;
  });
}

/**
 * Positions with the letterbox offset: a shape on the slide itself and a group's
 * own frame (its children keep the group's coordinate space). The shape tree's
 * root frame and everything inside a group are left alone.
 */
function moveOffsets(xml: string, factor: number, shift: { x: number; y: number }): string {
  let depth = 0;
  let inGroupProps = false;
  return xml.replace(
    /<(\/?)p:grpSp>|<p:grpSpPr\b[^>]*?(\/?)>|<\/p:grpSpPr>|<a:off x="(-?\d+)" y="(-?\d+)"/g,
    (match, close?: string, selfClosing?: string, x?: string, y?: string) => {
      if (x === undefined || y === undefined) {
        if (match.startsWith("<p:grpSpPr")) inGroupProps = selfClosing !== "/";
        else if (match === "</p:grpSpPr>") inGroupProps = false;
        else depth += close === "/" ? -1 : 1;
        return match;
      }
      const own = inGroupProps ? depth === 1 : depth === 0;
      const dx = own ? shift.x : 0;
      const dy = own ? shift.y : 0;
      return `<a:off x="${Math.round(Number(x) * factor + dx)}" y="${Math.round(Number(y) * factor + dy)}"`;
    }
  );
}

function scaleExtent(xml: string, sx: number, sy: number): string {
  return xml.replace(
    /<a:(ext|chExt) cx="(\d+)" cy="(\d+)"/g,
    (_m, tag: string, cx: string, cy: string) =>
      `<a:${tag} cx="${Math.round(Number(cx) * sx)}" cy="${Math.round(Number(cy) * sy)}"`
  );
}

/** Stretch: every offset and extent by its own axis ratio (what the chat creators have always done). */
export function stretchSlide(xml: string, from: SlideFrame, to: SlideFrame): string {
  const sx = to.cx / from.cx;
  const sy = to.cy / from.cy;
  if (near(sx, 1) && near(sy, 1)) return xml;
  return scaleExtent(
    xml.replace(
      /<a:(off|chOff) x="(-?\d+)" y="(-?\d+)"/g,
      (_m, tag: string, x: string, y: string) =>
        `<a:${tag} x="${Math.round(Number(x) * sx)}" y="${Math.round(Number(y) * sy)}"`
    ),
    sx,
    sy
  );
}

/** Fit: one ratio for both axes, the slide centred in the template's frame. */
export function fitSlide(xml: string, from: SlideFrame, to: SlideFrame): string {
  const factor = Math.min(to.cx / from.cx, to.cy / from.cy);
  const shift = { x: (to.cx - from.cx * factor) / 2, y: (to.cy - from.cy * factor) / 2 };
  if (near(factor, 1) && Math.abs(shift.x) < 1 && Math.abs(shift.y) < 1) return xml;
  const moved = moveOffsets(xml, factor, shift).replace(
    /<a:chOff x="(-?\d+)" y="(-?\d+)"/g,
    (_m, x: string, y: string) =>
      `<a:chOff x="${Math.round(Number(x) * factor)}" y="${Math.round(Number(y) * factor)}"`
  );
  return scaleExtents(scaleExtent(moved, factor, factor), factor);
}

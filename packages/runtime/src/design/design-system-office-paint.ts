/**
 * What one slide, layout or master part paints: its XML read as a stream of
 * tags into filled areas, gradients, the background, text colors and typefaces
 * (`design-system-office-usage.ts` counts them across the package).
 */

import type { ThemeScheme } from "../tools/office-edit/template-theme.js";
import { attrOf, GroupScales, numAttr, tail, walkTags } from "./design-system-office-xml.js";
import {
  countFace,
  countRun,
  emptyCensus,
  isTitlePlaceholder,
  type TypefaceCensus
} from "./design-system-office-fonts.js";
import {
  applyColorOps,
  schemeHex,
  systemHex,
  type ColorMap,
  type ColorOp
} from "./design-system-office-color.js";

export interface GradientStop {
  color: string;
  /** 0–100 */
  pos: number;
}

interface SlideSize {
  widthEmu: number;
  heightEmu: number;
}

export interface PaintEntry {
  color: string;
  area: number;
}
export interface GradientPaint {
  stops: GradientStop[];
  angle: number | null;
  area: number;
}
interface Background {
  solid: string | null;
  entries: PaintEntry[];
  gradient: GradientPaint | null;
}
export interface PartPaint {
  entries: PaintEntry[];
  gradients: GradientPaint[];
  background: Background | null;
  texts: Map<string, number>;
  fonts: TypefaceCensus;
  showMasterSp: boolean;
}

/**
 * Width of an outline without `w`: PowerPoint's default line.
 * @provenance external
 */
const DEFAULT_LINE_EMU = 9_525;
/**
 * `ang` is in 60000ths of a degree.
 * @provenance external
 */
const ANGLE_UNIT = 60_000;
/**
 * Gradient stop positions are in 1000ths of a percent.
 * @provenance external
 */
const POSITION_UNIT = 1_000;
/**
 * Transform values are in 100000ths.
 * @provenance external
 */
const FRACTION_UNIT = 100_000;

const COLOR_ELEMENTS = new Set(["a:srgbClr", "a:schemeClr", "a:sysClr"]);
const SHAPES = new Set(["p:sp", "p:cxnSp", "p:pic"]);
export const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

interface Shape {
  cx: number;
  cy: number;
  hidden: boolean;
  /** A title placeholder: its text is a heading. */
  title: boolean;
  connector: boolean;
  solid: string | null;
  line: string | null;
  lineWidth: number;
  gradient: GradientPaint | null;
  scaleX: number;
  scaleY: number;
}
interface OpenColor {
  element: string;
  role: "fill" | "line" | "background" | "text" | "stop";
  base: string | null;
  ops: ColorOp[];
  depth: number;
}
interface OpenGradient {
  paint: GradientPaint;
  owner: "shape" | "background";
  depth: number;
  position: number;
}
interface Walk {
  scheme: ThemeScheme;
  map: ColorMap;
  slide: SlideSize;
  path: string[];
  groups: GroupScales;
  shape: Shape | null;
  color: OpenColor | null;
  gradient: OpenGradient | null;
  background: Background | null;
  out: PartPaint;
}

function roleOf(walk: Walk): OpenColor["role"] | null {
  const { path } = walk;
  const parent = path[path.length - 1];
  const owner = path[path.length - 2];
  if (parent === "a:gs" && walk.gradient) return "stop";
  if (parent === "p:bgRef" && walk.background) return "background";
  if (parent !== "a:solidFill") return null;
  if (owner === "p:spPr" && walk.shape) return "fill";
  if (owner === "p:bgPr" && walk.background) return "background";
  if (owner === "a:rPr" || owner === "a:defRPr") return "text";
  return tail(path, 3) === "p:spPr/a:ln/a:solidFill" && walk.shape ? "line" : null;
}

function startColor(walk: Walk, element: string, attrs: string): void {
  const role = roleOf(walk);
  if (!role) return;
  const val = attrOf(attrs, "val") ?? "";
  const base =
    element === "a:srgbClr"
      ? /^[0-9a-f]{6}$/i.test(val)
        ? val.toUpperCase()
        : null
      : element === "a:schemeClr"
        ? schemeHex(val, walk.scheme, walk.map)
        : systemHex(attrOf(attrs, "lastClr"), val);
  walk.color = { element, role, base, ops: [], depth: walk.path.length };
}

function finishColor(walk: Walk, open: OpenColor): void {
  walk.color = null;
  if (!open.base) return;
  const color = applyColorOps(open.base, open.ops);
  if (open.role === "text") {
    walk.out.texts.set(color, (walk.out.texts.get(color) ?? 0) + 1);
  } else if (open.role === "stop") {
    walk.gradient!.paint.stops.push({ color, pos: walk.gradient!.position });
  } else if (open.role === "background") {
    walk.background!.solid = color;
  } else if (walk.shape) {
    if (open.role === "fill") walk.shape.solid = color;
    else walk.shape.line = color;
  }
}

function onExtent(walk: Walk, name: string, attrs: string): void {
  const cx = numAttr(attrs, "cx");
  const cy = numAttr(attrs, "cy");
  if (cx === null || cy === null) return;
  if (tail(walk.path, 3) === "p:grpSp/p:grpSpPr/a:xfrm") walk.groups.extent(name, cx, cy);
  else if (name === "a:ext" && walk.shape && walk.path[walk.path.length - 2] === "p:spPr") {
    walk.shape.cx = cx;
    walk.shape.cy = cy;
  }
}

function startGradient(walk: Walk): void {
  const owner = walk.path[walk.path.length - 1];
  const target =
    owner === "p:spPr" && walk.shape ? "shape" : owner === "p:bgPr" ? "background" : null;
  if (!target || (target === "background" && !walk.background)) return;
  walk.gradient = {
    paint: { stops: [], angle: null, area: 0 },
    owner: target,
    depth: walk.path.length,
    position: 0
  };
}

const runKind = (walk: Walk): "title" | "other" => (walk.shape?.title ? "title" : "other");

/** Whether the open path ends in a run's own properties (`a:r/a:rPr`, `a:fld/a:rPr`). */
const isRunProperties = (path: readonly string[]): boolean =>
  path[path.length - 1] === "a:rPr" && ["a:r", "a:fld"].includes(path[path.length - 2] ?? "");

function open(walk: Walk, name: string, attrs: string): void {
  if (walk.color && walk.path[walk.path.length - 1] === walk.color.element) {
    const val = numAttr(attrs, "val");
    if (val !== null)
      walk.color.ops.push({ name: name.replace(/^a:/, ""), val: val / FRACTION_UNIT });
  } else if (COLOR_ELEMENTS.has(name)) startColor(walk, name, attrs);
  else if (name === "p:grpSp") walk.groups.enter();
  else if (SHAPES.has(name)) {
    const { sx, sy } = walk.groups.scale();
    walk.shape = {
      cx: 0,
      cy: 0,
      hidden: false,
      title: false,
      connector: name === "p:cxnSp",
      solid: null,
      line: null,
      lineWidth: DEFAULT_LINE_EMU,
      gradient: null,
      scaleX: sx,
      scaleY: sy
    };
  } else if (name === "p:cNvPr" && walk.shape) walk.shape.hidden = attrOf(attrs, "hidden") === "1";
  else if (name === "p:ph" && walk.shape)
    walk.shape.title = isTitlePlaceholder(attrOf(attrs, "type"));
  else if (name === "a:r" || name === "a:fld") countRun(walk.out.fonts, runKind(walk));
  else if (name === "a:latin" && isRunProperties(walk.path)) {
    countFace(walk.out.fonts, runKind(walk), attrs);
  } else if (name === "a:ext" || name === "a:chExt") onExtent(walk, name, attrs);
  else if (name === "a:ln" && walk.shape && walk.path[walk.path.length - 1] === "p:spPr") {
    walk.shape.lineWidth = numAttr(attrs, "w") ?? DEFAULT_LINE_EMU;
  } else if (name === "a:gradFill") startGradient(walk);
  else if (name === "a:gs" && walk.gradient) {
    walk.gradient.position = (numAttr(attrs, "pos") ?? 0) / POSITION_UNIT;
  } else if (
    name === "a:lin" &&
    walk.gradient &&
    walk.path[walk.path.length - 1] === "a:gradFill"
  ) {
    walk.gradient.paint.angle = (numAttr(attrs, "ang") ?? 0) / ANGLE_UNIT;
  } else if (name === "p:bg") {
    walk.background = { solid: null, entries: [], gradient: null };
  }
}

/** A gradient's stops, each with an equal share of the painted area. */
function spreadGradient(paint: GradientPaint, area: number, into: PaintEntry[]): void {
  paint.area = area;
  for (const stop of paint.stops) into.push({ color: stop.color, area: area / paint.stops.length });
}

function finishShape(walk: Walk, shape: Shape): void {
  walk.shape = null;
  const { widthEmu, heightEmu } = walk.slide;
  const width = shape.cx * shape.scaleX;
  const height = shape.cy * shape.scaleY;
  if (shape.hidden || width * height + width + height === 0) return;
  const area = clamp01((width * height) / (widthEmu * heightEmu));
  if (shape.solid) walk.out.entries.push({ color: shape.solid, area });
  if (shape.gradient?.stops.length) {
    spreadGradient(shape.gradient, area, walk.out.entries);
    walk.out.gradients.push(shape.gradient);
  }
  if (shape.line) {
    const length = shape.connector ? width + height : 2 * (width + height);
    walk.out.entries.push({
      color: shape.line,
      area: clamp01((length * shape.lineWidth) / (widthEmu * heightEmu))
    });
  }
}

function finishBackground(walk: Walk, background: Background): void {
  walk.background = null;
  if (background.solid) background.entries.push({ color: background.solid, area: 1 });
  if (background.gradient?.stops.length) {
    spreadGradient(background.gradient, 1, background.entries);
  } else background.gradient = null;
  walk.out.background = background;
}

function close(walk: Walk, name: string): void {
  if (walk.color && name === walk.color.element && walk.path.length === walk.color.depth) {
    finishColor(walk, walk.color);
  } else if (name === "a:gradFill" && walk.gradient && walk.path.length === walk.gradient.depth) {
    const { paint, owner } = walk.gradient;
    walk.gradient = null;
    if (owner === "shape" && walk.shape) walk.shape.gradient = paint;
    else if (walk.background) walk.background.gradient = paint;
  } else if (SHAPES.has(name) && walk.shape) finishShape(walk, walk.shape);
  else if (name === "p:grpSp") walk.groups.leave();
  else if (name === "p:bg" && walk.background) finishBackground(walk, walk.background);
}

export function paintOf(
  xml: string,
  scheme: ThemeScheme,
  map: ColorMap,
  slide: SlideSize
): PartPaint {
  const walk: Walk = {
    scheme,
    map,
    slide,
    path: [],
    groups: new GroupScales(),
    shape: null,
    color: null,
    gradient: null,
    background: null,
    out: {
      entries: [],
      gradients: [],
      background: null,
      texts: new Map(),
      fonts: emptyCensus(),
      showMasterSp: !/<p:(?:sldLayout|sld)\b[^>]*\bshowMasterSp="(?:0|false)"/.test(xml)
    }
  };
  walkTags(xml, walk.path, {
    open: (name, attrs) => open(walk, name, attrs),
    close: (name) => close(walk, name)
  });
  return walk.out;
}

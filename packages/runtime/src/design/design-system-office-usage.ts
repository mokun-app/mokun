import { resolvePartPath } from "../tools/document/zip-read.js";
import type { OoxmlPackage } from "../tools/office-edit/ooxml-package.js";
import { rels } from "../tools/office-edit/pptx-template-master.js";
import { parseThemeScheme, type ThemeScheme } from "../tools/office-edit/template-theme.js";
import type { TemplateStructure } from "./design-system-office-catalog.js";
import { attrOf, GroupScales, numAttr, tail, walkTags } from "./design-system-office-xml.js";
import {
  countFace,
  countRun,
  emptyCensus,
  isTitlePlaceholder,
  mergeCensus,
  type TypefaceCensus
} from "./design-system-office-fonts.js";
import {
  applyColorOps,
  schemeHex,
  systemHex,
  withColorMap,
  type ColorMap,
  type ColorOp
} from "./design-system-office-color.js";

/**
 * What a PowerPoint template paints, counted the way the Figma import counts
 * fills (`fig-design-system.ts`): its theme scheme is often only the Office
 * chart palette, while the brand look is hard-coded in masters and layouts.
 *
 * The census reads the XML of every master, layout and slide as a stream of
 * tags (no tree: a path of open elements decides what a color is):
 *
 * - shape fills (`p:sp`, `p:cxnSp`, `p:pic`, also inside `p:grpSp`) weigh the
 *   shape's area as a fraction of the slide — `a:xfrm/a:ext`, scaled by every
 *   enclosing group's `ext / chExt`, clamped to 1; a gradient gives each stop an
 *   equal share of its shape's area; outlines weigh their stroked length times
 *   the line width; `noFill`, picture and pattern fills do not count;
 * - backgrounds (`p:bg`) cover the whole slide;
 * - text colors (`a:rPr`, `a:defRPr`) count runs, apart from areas;
 * - linear gradients are kept with their stops and angle;
 * - text runs and the typefaces they name are counted in the same walk
 *   (`design-system-office-fonts.ts` turns them into the font tokens).
 *
 * Counting units are the layouts (master shapes + layout shapes, background
 * from the nearest part that has one) and the slides of the package, which see
 * their layout and master the same way; `showMasterSp="0"` hides what lies
 * below. A color painted several times in one unit is clamped to that unit's
 * area, so a share reads as "painted on N % of the slide area" and never
 * exceeds 100. Placeholders that inherit their position, `p:style` fill
 * references, picture fills and table cells are not counted.
 */

/** One color of the census; `color` is `RRGGBB`. */
export interface UsedColor {
  color: string;
  /** Painted area as a fraction of the average unit (0–1). */
  share: number;
  /** Text runs in this color. */
  textUses: number;
}

export interface UsedGradient {
  stops: Array<{ color: string; /** 0–100 */ pos: number }>;
  /** OOXML `lin ang` in degrees, clockwise from the x axis (0 = left to right). */
  angle: number;
  share: number;
}

export interface OfficeColorUsage {
  layouts: number;
  slides: number;
  /** Every painted or text color, widest paint first, then most text. */
  colors: UsedColor[];
  /** Linear gradients, widest first. */
  gradients: UsedGradient[];
  /** Solid slide backgrounds: the units that show each one, most first. */
  backgrounds: Array<{ color: string; units: number }>;
  /** Runs and typefaces of the same parts. */
  typefaces: TypefaceCensus;
}

interface PaintEntry {
  color: string;
  area: number;
}
interface GradientPaint {
  stops: UsedGradient["stops"];
  angle: number | null;
  area: number;
}
interface Background {
  solid: string | null;
  entries: PaintEntry[];
  gradient: GradientPaint | null;
}
interface PartPaint {
  entries: PaintEntry[];
  gradients: GradientPaint[];
  background: Background | null;
  texts: Map<string, number>;
  fonts: TypefaceCensus;
  showMasterSp: boolean;
}

/**
 * Slides read per package: a deck of hundreds shows its usage in the first few
 * dozen.
 * @provenance cap
 */
const MAX_SLIDES = 120;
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
const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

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
  slide: { widthEmu: number; heightEmu: number };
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

function paintOf(xml: string, scheme: ThemeScheme, map: ColorMap, slide: Walk["slide"]): PartPaint {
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

/** The effective color map of a part: its parent's, overridden by its own `a:overrideClrMapping`. */
function mapOf(xml: string, parent: ColorMap): ColorMap {
  const tag = /<a:overrideClrMapping\b[^>]*>/.exec(xml)?.[0];
  if (!tag) return parent;
  const declared = Object.fromEntries(
    ["bg1", "tx1", "bg2", "tx2"].flatMap((key) => {
      const slot = attrOf(tag, key);
      return slot ? [[key, slot]] : [];
    })
  );
  return withColorMap(parent, declared);
}

interface Parts {
  master: PartPaint;
  layout: PartPaint;
  slide: PartPaint | null;
}

/** The parts whose shapes a unit shows, top first. */
function shownParts({ master, layout, slide }: Parts): PartPaint[] {
  const parts: PartPaint[] = [];
  if (slide) parts.push(slide);
  if (!slide || slide.showMasterSp) {
    parts.push(layout);
    if (layout.showMasterSp) parts.push(master);
  }
  return parts;
}

interface Tally {
  area: Map<string, number>;
  texts: Map<string, number>;
  gradients: Map<string, UsedGradient>;
  backgrounds: Map<string, number>;
  fonts: TypefaceCensus;
}

function addUnit(tally: Tally, parts: Parts): void {
  const unit = new Map<string, number>();
  const background = [parts.slide, parts.layout, parts.master].find(
    (part) => part?.background
  )?.background;
  const painted = shownParts(parts).flatMap((part) => {
    for (const gradient of part.gradients) addGradient(tally, gradient);
    return part.entries;
  });
  for (const entry of [...painted, ...(background?.entries ?? [])]) {
    unit.set(entry.color, (unit.get(entry.color) ?? 0) + entry.area);
  }
  if (background?.gradient) addGradient(tally, background.gradient);
  if (background?.solid) {
    tally.backgrounds.set(background.solid, (tally.backgrounds.get(background.solid) ?? 0) + 1);
  }
  for (const [color, area] of unit) {
    tally.area.set(color, (tally.area.get(color) ?? 0) + clamp01(area));
  }
}

function addGradient(tally: Tally, gradient: GradientPaint): void {
  if (gradient.angle === null || new Set(gradient.stops.map((stop) => stop.color)).size < 2) return;
  const stops = [...gradient.stops].sort((a, b) => a.pos - b.pos);
  const key = `${gradient.angle}|${stops.map((stop) => `${stop.color}@${stop.pos}`).join(",")}`;
  const known = tally.gradients.get(key);
  if (known) known.share += gradient.area;
  else tally.gradients.set(key, { stops, angle: gradient.angle, share: gradient.area });
}

function themeOf(pkg: OoxmlPackage, themePart: string | null): ThemeScheme {
  const part =
    themePart ?? pkg.names().find((name) => /^ppt\/theme\/theme\d+\.xml$/.test(name)) ?? null;
  return parseThemeScheme(part ? (pkg.text(part) ?? "") : "");
}

export const slidePartsOf = (pkg: OoxmlPackage, limit = MAX_SLIDES): string[] =>
  pkg
    .names()
    .filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name))
    .sort((a, b) => Number(/\d+/.exec(a.slice(10))![0]) - Number(/\d+/.exec(b.slice(10))![0]))
    .slice(0, limit);

/** The census of a presentation / template package (see the module comment). */
export function readColorUsage(pkg: OoxmlPackage, structure: TemplateStructure): OfficeColorUsage {
  const slide = structure.slideSize;
  const schemes = structure.masters.map((master) => themeOf(pkg, master.themePart));
  const masterPaints = structure.masters.map((master, index) =>
    paintOf(pkg.text(master.part) ?? "", schemes[index]!, withColorMap({}, master.colorMap), slide)
  );
  const layoutMaps: ColorMap[] = [];
  const layoutPaints = structure.layouts.map((layout, index) => {
    const xml = pkg.text(layout.part) ?? "";
    const master = structure.masters[layout.master - 1];
    const map = mapOf(xml, withColorMap({}, master?.colorMap ?? {}));
    layoutMaps[index] = map;
    return paintOf(xml, schemes[layout.master - 1] ?? themeOf(pkg, null), map, slide);
  });
  const tally: Tally = {
    area: new Map(),
    texts: new Map(),
    gradients: new Map(),
    backgrounds: new Map(),
    fonts: emptyCensus()
  };
  const countTexts = (part: PartPaint) => {
    mergeCensus(tally.fonts, part.fonts);
    for (const [color, uses] of part.texts)
      tally.texts.set(color, (tally.texts.get(color) ?? 0) + uses);
  };
  masterPaints.forEach(countTexts);
  layoutPaints.forEach(countTexts);
  for (const [index, layout] of structure.layouts.entries()) {
    addUnit(tally, {
      master: masterPaints[layout.master - 1]!,
      layout: layoutPaints[index]!,
      slide: null
    });
  }
  let slides = 0;
  for (const part of slidePartsOf(pkg)) {
    const rel = rels(pkg, part).find((entry) => entry.type.endsWith("/slideLayout"));
    const layoutPart = rel ? resolvePartPath(part, rel.target) : null;
    const index = structure.layouts.findIndex((layout) => layout.part === layoutPart);
    if (index < 0) continue;
    const layout = structure.layouts[index]!;
    const xml = pkg.text(part) ?? "";
    const painted = paintOf(
      xml,
      schemes[layout.master - 1] ?? themeOf(pkg, null),
      mapOf(xml, layoutMaps[index]!),
      slide
    );
    countTexts(painted);
    addUnit(tally, {
      master: masterPaints[layout.master - 1]!,
      layout: layoutPaints[index]!,
      slide: painted
    });
    slides += 1;
  }
  return summarize(tally, structure.layouts.length, slides);
}

function summarize(tally: Tally, layouts: number, slides: number): OfficeColorUsage {
  const units = Math.max(1, layouts + slides);
  const colors = [...new Set([...tally.area.keys(), ...tally.texts.keys()])].map(
    (color): UsedColor => ({
      color,
      share: (tally.area.get(color) ?? 0) / units,
      textUses: tally.texts.get(color) ?? 0
    })
  );
  colors.sort((a, b) => b.share - a.share || b.textUses - a.textUses);
  return {
    layouts,
    slides,
    colors,
    gradients: [...tally.gradients.values()]
      .map((gradient) => ({ ...gradient, share: gradient.share / units }))
      .sort((a, b) => b.share - a.share),
    backgrounds: [...tally.backgrounds]
      .map(([color, count]) => ({ color, units: count }))
      .sort((a, b) => b.units - a.units),
    typefaces: tally.fonts
  };
}

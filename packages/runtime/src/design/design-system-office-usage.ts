import { resolvePartPath } from "../tools/document/zip-read.js";
import type { OoxmlPackage } from "../tools/office-edit/ooxml-package.js";
import { rels } from "../tools/office-edit/pptx-template-master.js";
import { parseThemeScheme, type ThemeScheme } from "../tools/office-edit/template-theme.js";
import type { TemplateStructure } from "./design-system-office-catalog.js";
import { attrOf } from "./design-system-office-xml.js";
import { emptyCensus, mergeCensus, type TypefaceCensus } from "./design-system-office-fonts.js";
import { withColorMap, type ColorMap } from "./design-system-office-color.js";
import {
  clamp01,
  paintOf,
  type GradientPaint,
  type GradientStop,
  type PartPaint
} from "./design-system-office-paint.js";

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
  stops: GradientStop[];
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

/**
 * Slides read per package: a deck of hundreds shows its usage in the first few
 * dozen.
 * @provenance cap
 */
const MAX_SLIDES = 120;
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

/** The first master's theme (its own color map decides which slot is background and text). */
export function themeOf(pkg: OoxmlPackage, themePart: string | null): ThemeScheme {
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

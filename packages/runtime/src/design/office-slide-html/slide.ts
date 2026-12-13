import { parseXml } from "../../tools/document/xml-lite.js";
import { resolvePartPath } from "../../tools/document/zip-read.js";
import type { OoxmlPackage } from "../../tools/office-edit/ooxml-package.js";
import { rels } from "../../tools/office-edit/pptx-template-master.js";
import { parseThemeScheme } from "../../tools/office-edit/template-theme.js";
import { schemeHex, withColorMap, type ColorMap } from "../design-system-office-color.js";
import type { TemplateStructure } from "../design-system-office-catalog.js";
import { colorTokens, readColor, type ColorScope } from "./colors.js";
import type { PartScope, RenderEnv, SlideHtml, SlideHtmlContext } from "./env.js";
import { cssPaint, themeFill, themeFormats, readPaint, type Paint } from "./fill.js";
import type { Mapper } from "./frame.js";
import { placeholderShapes, type InheritanceShapes } from "./placeholders.js";
import { readFontRef } from "./text-model.js";
import { resolvedFill } from "./shape.js";
import { renderTree } from "./tree.js";
import { CANVAS, fmt } from "./units.js";
import { EMPTY, at, attr, boolAttr, firstChild, type XmlElement } from "./xml.js";
import { escapeAttr, slotCounter } from "./html.js";
import type { ThemeFonts } from "./text-css.js";

/**
 * One slide as a `<section data-slide>` on the 1920 × 1080 canvas: the
 * background and the layout's and master's chrome (marked `data-layout-part`)
 * first, then the slide's own shapes, all positioned absolutely.
 */

const PRESENTATION = "ppt/presentation.xml";
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
/** The hyperlink color of a theme that names none: Office's own blue. */
const DEFAULT_LINK = "0563C1";

interface Source {
  part: string;
  root: XmlElement;
  tree: XmlElement | undefined;
}

function open(pkg: OoxmlPackage, part: string, rootName: string): Source {
  const root = at(parseXml(pkg.text(part) ?? ""), rootName) ?? EMPTY;
  return { part, root, tree: at(root, "cSld/spTree") };
}

const related = (pkg: OoxmlPackage, from: string, kind: string): string | undefined => {
  const rel = rels(pkg, from).find((entry) => entry.type === `${REL}/${kind}` && !entry.external);
  const target = rel ? resolvePartPath(from, rel.target) : undefined;
  return target && pkg.has(target) ? target : undefined;
};

/** The placeholder shapes of a slide's layout and master: what its placeholders inherit a frame from. */
export function slideInheritance(pkg: OoxmlPackage, slidePart: string): InheritanceShapes {
  const layoutPart = related(pkg, slidePart, "slideLayout");
  const masterPart = layoutPart ? related(pkg, layoutPart, "slideMaster") : undefined;
  const shapesOf = (part: string | undefined, root: string): XmlElement[] => {
    const tree = part ? open(pkg, part, root).tree : undefined;
    return tree ? placeholderShapes(tree) : [];
  };
  return {
    layoutShapes: shapesOf(layoutPart, "sldLayout"),
    masterShapes: shapesOf(masterPart, "sldMaster")
  };
}

/** The color map a part states over its parent's (`a:overrideClrMapping`). */
function mapOf(root: XmlElement, parent: ColorMap): ColorMap {
  const override = at(root, "clrMapOvr/overrideClrMapping");
  if (!override) return parent;
  const declared = Object.fromEntries(
    ["bg1", "tx1", "bg2", "tx2"].flatMap((key) => {
      const slot = attr(override, key);
      return slot ? [[key, slot]] : [];
    })
  );
  return withColorMap(parent, declared);
}

const ratioLabel = (widthEmu: number, heightEmu: number): string => {
  const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));
  const divisor = gcd(widthEmu, heightEmu);
  const [w, h] = [widthEmu / divisor, heightEmu / divisor];
  return w <= 32 && h <= 32 ? `${w}:${h}` : `${fmt(widthEmu / heightEmu)}:1`;
};

/** The slide's placement on the canvas: uniform scale, centred. */
function canvasMapper(
  size: { widthEmu: number; heightEmu: number },
  canvas: { width: number; height: number }
) {
  const k = Math.min(canvas.width / size.widthEmu, canvas.height / size.heightEmu);
  const mapper: Mapper = {
    ox: 0,
    oy: 0,
    kx: k,
    ky: k,
    dx: (canvas.width - size.widthEmu * k) / 2,
    dy: (canvas.height - size.heightEmu * k) / 2
  };
  return { k, mapper, letterboxed: mapper.dx > 0.5 || mapper.dy > 0.5 };
}

function backgroundPaint(bg: XmlElement, scope: ColorScope, env: RenderEnv): Paint | undefined {
  const bgPr = firstChild(bg, "bgPr");
  if (bgPr) return readPaint(bgPr, scope);
  const ref = firstChild(bg, "bgRef");
  return ref
    ? themeFill(env.formats, Number(attr(ref, "idx") ?? 0), scope, readColor(ref, scope))
    : undefined;
}

interface Layer {
  source: Source;
  part: PartScope;
}

/** The nearest background among the slide, layout and master (topmost first), as a full-canvas element. */
function backgroundHtml(layers: readonly Layer[], env: RenderEnv): string {
  for (const { source, part } of layers) {
    const bg = at(source.root, "cSld/bg");
    const paint = bg ? resolvedFill(backgroundPaint(bg, part.colors, env), env, part) : undefined;
    if (!paint) continue;
    const css = cssPaint(paint, env.tokens);
    return css
      ? `<div data-name="Background"${part.chrome ? " data-layout-part" : ""} style="position:absolute;left:0;top:0;width:100%;height:100%;background:${css}"></div>`
      : "";
  }
  return "";
}

interface Chain {
  slide: Source;
  layout: Source;
  master: Source;
  themePart: string | undefined;
  /** The master's `bg1` / `tx1` / `bg2` / `tx2` mapping. */
  colorMap: ColorMap;
  layoutName: string;
}

function loadChain(pkg: OoxmlPackage, slidePart: string, structure: TemplateStructure): Chain {
  const none: Source = { part: "", root: EMPTY, tree: undefined };
  const layoutPart = related(pkg, slidePart, "slideLayout");
  const masterPart = layoutPart ? related(pkg, layoutPart, "slideMaster") : undefined;
  const layout = layoutPart ? open(pkg, layoutPart, "sldLayout") : none;
  const named = structure.layouts.find((entry) => entry.part === layoutPart)?.name;
  const record = structure.masters.find((entry) => entry.part === masterPart);
  return {
    slide: open(pkg, slidePart, "sld"),
    layout,
    master: masterPart ? open(pkg, masterPart, "sldMaster") : none,
    themePart: record?.themePart ?? undefined,
    colorMap: record?.colorMap ?? {},
    layoutName: named ?? attr(at(layout.root, "cSld") ?? EMPTY, "name") ?? ""
  };
}

interface Scopes {
  slide: ColorScope;
  layout: ColorScope;
  master: ColorScope;
}

/** Each part's colors: the master's map, the layout's override over it, the slide's over that. */
function scopesOf(chain: Chain, pkg: OoxmlPackage): Scopes {
  const scheme = parseThemeScheme(chain.themePart ? (pkg.text(chain.themePart) ?? "") : "");
  const master = withColorMap({}, chain.colorMap);
  const layout = mapOf(chain.layout.root, master);
  const slide = mapOf(chain.slide.root, layout);
  return {
    slide: { scheme, map: slide },
    layout: { scheme, map: layout },
    master: { scheme, map: master }
  };
}

function buildEnv(
  pkg: OoxmlPackage,
  context: SlideHtmlContext,
  chain: Chain,
  scope: ColorScope,
  k: number,
  notes: string[]
): RenderEnv {
  const presentation = at(parseXml(pkg.text(PRESENTATION) ?? ""), "presentation");
  const tableStyles = related(pkg, PRESENTATION, "tableStyles");
  const themeXml = chain.themePart ? (pkg.text(chain.themePart) ?? "") : "";
  const themeRoot = at(parseXml(themeXml), "theme");
  const link = schemeHex("hlink", scope.scheme, scope.map) ?? DEFAULT_LINK;
  const txStyles = at(chain.master.root, "txStyles");
  const defaults = presentation ? firstChild(presentation, "defaultTextStyle") : undefined;
  const style = (name: string): XmlElement | undefined =>
    txStyles ? firstChild(txStyles, name) : undefined;
  return {
    pkg,
    context,
    tokens: colorTokens(context.tokens),
    k,
    formats: themeFormats(themeRoot),
    theme: themeFontsOf(themeRoot),
    hyperlink: { hex: link, alpha: 1 },
    ...(defaults ? { defaultText: defaults } : {}),
    masterText: {
      ...(style("titleStyle") ? { title: style("titleStyle")! } : {}),
      ...(style("bodyStyle") ? { body: style("bodyStyle")! } : {}),
      ...(style("otherStyle") ? { other: style("otherStyle")! } : {})
    },
    layoutShapes: chain.layout.tree ? placeholderShapes(chain.layout.tree) : [],
    masterShapes: chain.master.tree ? placeholderShapes(chain.master.tree) : [],
    ...(tableStyles
      ? { tableStyles: at(parseXml(pkg.text(tableStyles) ?? ""), "tblStyleLst") ?? EMPTY }
      : {}),
    note: (message) => {
      if (!notes.includes(message)) notes.push(message);
    },
    slot: slotCounter()
  };
}

/** The theme's major and minor Latin fonts with the family class they declare. */
function themeFontsOf(theme: XmlElement | undefined): ThemeFonts {
  const major = readFontRef(at(theme, "themeElements/fontScheme/majorFont"));
  const minor = readFontRef(at(theme, "themeElements/fontScheme/minorFont"));
  return { ...(major ? { major } : {}), ...(minor ? { minor } : {}) };
}

/** One slide of a presentation package as an HTML snippet on the deck stage. */
export function convertSlideToHtml(
  pkg: OoxmlPackage,
  slidePart: string,
  context: SlideHtmlContext
): SlideHtml {
  const notes: string[] = [];
  const chain = loadChain(pkg, slidePart, context.structure);
  const scopes = scopesOf(chain, pkg);
  const canvas = context.canvas ?? CANVAS;
  const { k, mapper, letterboxed } = canvasMapper(context.structure.slideSize, canvas);
  if (letterboxed) {
    const { widthEmu, heightEmu } = context.structure.slideSize;
    notes.push(
      `letterboxed ${ratioLabel(widthEmu, heightEmu)}: the slide is centred at a uniform scale on the 16:9 canvas`
    );
  }
  const env = buildEnv(pkg, context, chain, scopes.slide, k, notes);
  const layers: Layer[] = [
    { source: chain.slide, part: { part: slidePart, colors: scopes.slide, chrome: false } },
    {
      source: chain.layout,
      part: { part: chain.layout.part, colors: scopes.layout, chrome: true }
    },
    { source: chain.master, part: { part: chain.master.part, colors: scopes.master, chrome: true } }
  ];
  const showLayout = boolAttr(chain.slide.root, "showMasterSp") !== false;
  const showMaster = showLayout && boolAttr(chain.layout.root, "showMasterSp") !== false;
  const drawn = [
    showMaster ? layers[2]! : undefined,
    showLayout ? layers[1]! : undefined,
    layers[0]!
  ];
  const html = [
    backgroundHtml(layers, env),
    ...drawn.map((layer) =>
      layer?.source.tree ? renderTree(layer.source.tree, mapper, env, layer.part) : ""
    )
  ].join("");
  const layoutAttribute = chain.layoutName ? ` data-layout="${escapeAttr(chain.layoutName)}"` : "";
  return {
    html: `<section data-slide${layoutAttribute} style="position:relative;width:${canvas.width}px;height:${canvas.height}px;overflow:hidden">${html}</section>`,
    notes
  };
}

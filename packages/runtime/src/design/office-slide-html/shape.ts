import { resolvePartPath } from "../../tools/document/zip-read.js";
import { rels } from "../../tools/office-edit/pptx-template-master.js";
import { resolveMedia, type PartScope, type RenderEnv } from "./env.js";
import {
  readPaint,
  readStroke,
  readStyle,
  type Paint,
  type Stroke,
  type StyleRefs
} from "./fill.js";
import { boxOf, readXfrm, type Mapper } from "./frame.js";
import { customPaths } from "./geometry-custom.js";
import { adjustOf, presetPaths, roundRectRadius, type ShapePath } from "./geometry-preset.js";
import { phOf, inheritFrom, type Inherited } from "./placeholders.js";
import {
  cssShape,
  svgShape,
  type BoxGeometry,
  type ShapeModel,
  type ShapeText
} from "./shape-draw.js";
import { NO_INSET } from "./text-box.js";
import { listStyleChain, readBody } from "./text-chain.js";
import { renderParagraphs } from "./text.js";
import type { Box } from "./units.js";
import { EMPTY, attr, boolAttr, firstChild, localName, type XmlElement } from "./xml.js";

/**
 * A `p:sp` / `p:cxnSp` as markup: its frame, geometry, fill and outline read
 * through the placeholder chain and the shape's `p:style`, its text through
 * the text chain.
 */

/** A rounded rectangle's text rectangle is inset by the corner circle's inscribed square. */
const INSCRIBED = 1 - Math.SQRT1_2;

type Geometry = { kind: "css"; geometry: BoxGeometry } | { kind: "paths"; paths: ShapePath[] };

const CSS_PRESETS = new Set(["rect", "flowChartProcess", "roundRect", "ellipse"]);

function geometryOf(
  holders: readonly XmlElement[],
  box: Box,
  extent: { cx: number; cy: number },
  fallback: string,
  env: RenderEnv,
  needsSvg: boolean
): Geometry {
  const holder = holders.find(
    (spPr) => firstChild(spPr, "prstGeom") || firstChild(spPr, "custGeom")
  );
  const custom = holder ? firstChild(holder, "custGeom") : undefined;
  if (custom) return { kind: "paths", paths: customPaths(custom, box, extent) };
  const prstGeom = holder ? firstChild(holder, "prstGeom") : undefined;
  const name = attr(prstGeom ?? EMPTY, "prst") ?? fallback;
  const adj = adjustOf(prstGeom);
  if (CSS_PRESETS.has(name) && !needsSvg) {
    const kind = name === "roundRect" ? "roundRect" : name === "ellipse" ? "ellipse" : "rect";
    return {
      kind: "css",
      geometry: { kind, radius: kind === "roundRect" ? roundRectRadius(box.w, box.h, adj) : 0 }
    };
  }
  const paths = presetPaths(name, box.w, box.h, adj);
  if (paths) return { kind: "paths", paths };
  env.note(`preset-bounding-box: ${name} drawn as its bounding box`);
  return { kind: "css", geometry: { kind: "rect", radius: 0 } };
}

function pictureUrl(embed: string, env: RenderEnv, part: PartScope): string | undefined {
  const rel = rels(env.pkg, part.part).find((entry) => entry.id === embed);
  return rel && !rel.external
    ? resolveMedia(env.context, resolvePartPath(part.part, rel.target))?.path
    : undefined;
}

export function resolvedFill(
  paint: Paint | undefined,
  env: RenderEnv,
  part: PartScope
): Paint | undefined {
  if (!paint) return undefined;
  if (paint.kind === "picture") {
    const url = pictureUrl(paint.embed, env, part);
    if (url) return { kind: "image", url };
    env.note("picture-fill-skipped: the image is not in the design system");
    return { kind: "none" };
  }
  if (paint.kind === "unsupported") {
    env.note(`fill-skipped: ${paint.what}`);
    return { kind: "none" };
  }
  return paint;
}

function textRect(geometry: Geometry, box: Box): ShapeText["rect"] {
  if (geometry.kind === "css" && geometry.geometry.kind === "ellipse") {
    return {
      left: (box.w * INSCRIBED) / 2,
      right: (box.w * INSCRIBED) / 2,
      top: (box.h * INSCRIBED) / 2,
      bottom: (box.h * INSCRIBED) / 2
    };
  }
  if (geometry.kind === "css" && geometry.geometry.kind === "roundRect") {
    const inset = geometry.geometry.radius * INSCRIBED;
    return { left: inset, right: inset, top: inset, bottom: inset };
  }
  return NO_INSET;
}

function shapeText(
  sp: XmlElement,
  inherited: Inherited | undefined,
  style: StyleRefs,
  env: RenderEnv,
  part: PartScope
): Pick<ShapeText, "html" | "body"> | undefined {
  const txBody = firstChild(sp, "txBody");
  if (!txBody) return undefined;
  const chain = listStyleChain(
    sp,
    inherited,
    env,
    style.fontColor ? { run: { color: style.fontColor } } : undefined
  );
  const { html, hasText } = renderParagraphs(txBody, chain, env, part);
  if (!hasText) return undefined;
  const body = readBody(sp, inherited);
  if (body.autofit) {
    env.note(
      `autofit-ignored: ${body.autofit === "norm" ? "shrink on overflow" : "resize shape to text"}`
    );
  }
  return { html, body };
}

/** The markup of a shape, or an empty string for one that draws nothing. */
export function renderShape(
  sp: XmlElement,
  mapper: Mapper,
  env: RenderEnv,
  part: PartScope
): string {
  const nv = firstChild(sp, "nvSpPr") ?? firstChild(sp, "nvCxnSpPr");
  const cNvPr = nv ? firstChild(nv, "cNvPr") : undefined;
  if (boolAttr(cNvPr, "hidden")) return "";
  const ph = phOf(sp);
  if (ph && part.chrome) return "";
  const inherited = ph ? inheritFrom(ph, env.layoutShapes, env.masterShapes) : undefined;
  const connector = localName(sp.name) === "cxnSp";
  const holders = [
    firstChild(sp, "spPr"),
    inherited?.layout && firstChild(inherited.layout, "spPr"),
    inherited?.master && firstChild(inherited.master, "spPr")
  ].filter((holder): holder is XmlElement => holder !== undefined);
  const xfrm = holders.map(readXfrm).find((found) => found !== undefined);
  if (!xfrm) return "";
  const box = boxOf(mapper, xfrm);
  const style = readStyle(firstChild(sp, "style"), env.formats, part.colors);
  const fill = resolvedFill(
    holders.map((holder) => readPaint(holder, part.colors)).find((found) => found !== undefined) ??
      style.fill,
    env,
    part
  );
  const stroke = [...holders]
    .reverse()
    .reduce<Stroke | undefined>(
      (base, holder) => readStroke(firstChild(holder, "ln"), part.colors, base),
      style.stroke
    );
  if (holders.some((holder) => (firstChild(holder, "effectLst")?.children.length ?? 0) > 0))
    env.note("effects-ignored: shadows and glows are not drawn");
  const needsSvg =
    stroke !== undefined &&
    stroke.paint.kind !== "none" &&
    (stroke.paint.kind !== "solid" ||
      stroke.dash !== undefined ||
      stroke.head !== undefined ||
      stroke.tail !== undefined);
  const geometry = geometryOf(
    holders,
    box,
    xfrm,
    connector ? "line" : "rect",
    env,
    needsSvg || connector
  );
  const text = connector ? undefined : shapeText(sp, inherited, style, env, part);
  const painted = (fill && fill.kind !== "none") || (stroke && stroke.paint.kind !== "none");
  if (!painted && !text) return "";
  const model: ShapeModel = {
    name: attr(cNvPr ?? EMPTY, "name") ?? "",
    box,
    xfrm,
    chrome: part.chrome,
    ...(ph ? { placeholder: { type: ph.type, idx: ph.idx } } : {}),
    ...(fill ? { fill } : {}),
    ...(stroke ? { stroke } : {}),
    ...(text ? { text: { ...text, rect: textRect(geometry, box) } } : {})
  };
  return geometry.kind === "css"
    ? cssShape(model, geometry.geometry, env)
    : svgShape(model, geometry.paths, env);
}

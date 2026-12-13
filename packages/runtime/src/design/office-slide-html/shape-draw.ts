import { cssColor } from "./colors.js";
import type { RenderEnv } from "./env.js";
import { cssPaint, svgPaint, type Paint, type Stroke } from "./fill.js";
import { placement, transformCss, type Xfrm } from "./frame.js";
import type { ShapePath } from "./geometry-preset.js";
import { bodyDeclarations, type Inset } from "./text-box.js";
import type { BodyProps } from "./text-chain.js";
import { fmt, pxText, type Box } from "./units.js";
import { definition, escapeAttr } from "./html.js";

/**
 * A shape as markup: one CSS box for the rectangle, rounded rectangle and
 * ellipse the editable export reads back as native shapes, an inline SVG for
 * every other outline, dash, arrowhead or custom geometry.
 */

export interface ShapeText {
  html: string;
  body: BodyProps;
  /** The geometry's text rectangle as insets in pixels. */
  rect: Inset;
}

export interface ShapeModel {
  name: string;
  description?: string;
  /** The placeholder the shape fills: written `data-ph` / `data-ph-idx`, which the editable export reads back. */
  placeholder?: { type: string; idx: number };
  /** The shape's own box, before its outline's half width. */
  box: Box;
  xfrm: Xfrm;
  fill?: Paint;
  stroke?: Stroke;
  text?: ShapeText;
  chrome: boolean;
}

export interface BoxGeometry {
  kind: "rect" | "roundRect" | "ellipse";
  /** Corner radius of a `roundRect` in pixels. */
  radius: number;
}

const attributes = (model: ShapeModel, extra: string): string =>
  ` data-name="${escapeAttr(model.name)}"${model.chrome ? " data-layout-part" : ""}${
    model.placeholder
      ? ` data-ph="${model.placeholder.type}"${model.placeholder.idx > 0 ? ` data-ph-idx="${model.placeholder.idx}"` : ""}`
      : ""
  }${extra}`;

const line = (stroke: Stroke | undefined, k: number): number =>
  stroke && stroke.paint.kind !== "none" ? stroke.width * k : 0;

/** A shape that is one CSS box: its border box is the outline's outer edge. */
export function cssShape(model: ShapeModel, geometry: BoxGeometry, env: RenderEnv): string {
  const { box, stroke, fill, text, xfrm } = model;
  const width = line(stroke, env.k);
  const outer: Box = {
    x: box.x - width / 2,
    y: box.y - width / 2,
    w: box.w + width,
    h: box.h + width
  };
  const radius = geometry.kind === "ellipse" ? "50%" : pxText(geometry.radius + width / 2);
  const background = cssPaint(fill, env.tokens);
  const declarations = [
    ...placement(outer),
    "box-sizing:border-box",
    ...(background ? [`background:${background}`] : []),
    ...(width > 0 && stroke?.paint.kind === "solid"
      ? [`border:${pxText(width)} solid ${cssColor(stroke.paint.color, env.tokens)}`]
      : []),
    ...(geometry.kind === "rect" ? [] : [`border-radius:${radius}`]),
    ...(transformCss(xfrm, false) ? [transformCss(xfrm, false)!] : [])
  ];
  const inner = text
    ? `;${bodyDeclarations(text.body, env.k, text.rect, width / 2).join(";")}`
    : "";
  return `<div${attributes(model, "")} style="${declarations.join(";")}${inner}">${text?.html ?? ""}</div>`;
}

const MARKER_SCALE: Readonly<Record<string, number>> = { sm: 2, med: 3, lg: 5 };
const POINTED = new Set(["triangle", "arrow", "stealth"]);

function markerPath(type: string): string {
  if (type === "oval") return '<circle cx="5" cy="5" r="5"/>';
  if (type === "diamond") return '<path d="M0 5L5 0L10 5L5 10Z"/>';
  return '<path d="M0 0L10 5L0 10Z"/>';
}

/** Arrowheads of a stroke: their `<marker>` definitions and the declarations that attach them. */
function markers(stroke: Stroke, color: string): { defs: string; style: string[] } {
  let defs = "";
  const style: string[] = [];
  for (const side of ["head", "tail"] as const) {
    const end = stroke[side];
    if (!end) continue;
    const [w = "med", l = "med"] = end.size.split("/");
    const marker = definition(
      "end",
      (id) =>
        `<marker id="${id}" viewBox="0 0 10 10" refX="${POINTED.has(end.type) ? 10 : 5}" refY="5" markerUnits="strokeWidth" markerWidth="${MARKER_SCALE[l] ?? 3}" markerHeight="${MARKER_SCALE[w] ?? 3}" orient="auto-start-reverse" style="fill:${color}">${markerPath(end.type)}</marker>`
    );
    defs += marker.markup;
    style.push(`marker-${side === "head" ? "start" : "end"}:url(#${marker.id})`);
  }
  return { defs, style };
}

function strokeDeclarations(
  stroke: Stroke | undefined,
  box: Box,
  env: RenderEnv
): { style: string[]; defs: string } {
  const width = line(stroke, env.k);
  if (!stroke || width === 0) return { style: ["stroke:none"], defs: "" };
  const paint = svgPaint(stroke.paint, box, env.tokens);
  const ends = markers(stroke, paint.value);
  const style = [
    `stroke:${paint.value}`,
    `stroke-width:${fmt(width)}`,
    ...(stroke.dash
      ? [`stroke-dasharray:${stroke.dash.map((part) => fmt(part * width)).join(" ")}`]
      : []),
    ...(stroke.cap ? [`stroke-linecap:${stroke.cap}`] : []),
    ...(stroke.join ? [`stroke-linejoin:${stroke.join}`] : []),
    ...ends.style
  ];
  return { style, defs: paint.defs + ends.defs };
}

/** A shape drawn as SVG paths in its own box; `flip` mirrors the drawing only, never the text. */
export function svgShape(model: ShapeModel, paths: readonly ShapePath[], env: RenderEnv): string {
  const { box, fill, stroke, xfrm, text } = model;
  const paint = svgPaint(fill, box, env.tokens);
  const pen = strokeDeclarations(stroke, box, env);
  const flips = [
    xfrm.flipH ? `matrix(-1 0 0 1 ${fmt(box.w)} 0)` : "",
    xfrm.flipV ? `matrix(1 0 0 -1 0 ${fmt(box.h)})` : ""
  ].filter(Boolean);
  const drawn = paths
    .map((path) => {
      const fillStyle = path.fill ? `fill:${paint.value}` : "fill:none";
      const strokeStyle = path.stroke ? pen.style.join(";") : "stroke:none";
      return `<path d="${path.d}" style="${fillStyle};${strokeStyle}"/>`;
    })
    .join("");
  const defs = `${paint.defs}${pen.defs}`;
  const body = flips.length > 0 ? `<g transform="${flips.join(" ")}">${drawn}</g>` : drawn;
  // A zero width or height disables an SVG; a line along an axis has one, so the canvas is at least 1 px.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${fmt(Math.max(box.w, 1))}" height="${fmt(Math.max(box.h, 1))}" style="position:absolute;left:0;top:0;overflow:visible">${defs ? `<defs>${defs}</defs>` : ""}${body}</svg>`;
  const overlay = text
    ? `<div style="position:absolute;left:0;top:0;width:${pxText(box.w)};height:${pxText(box.h)};box-sizing:border-box;${bodyDeclarations(text.body, env.k, text.rect).join(";")}">${text.html}</div>`
    : "";
  const rotation = transformCss(xfrm, false);
  return `<div${attributes(model, "")} style="${[...placement(box), ...(rotation ? [rotation] : [])].join(";")}">${svg}${overlay}</div>`;
}

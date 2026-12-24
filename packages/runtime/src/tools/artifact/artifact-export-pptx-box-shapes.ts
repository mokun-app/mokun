/**
 * A unit that is one element's own CSS box (`deck-layer-shape-script.ts`) as a
 * native PowerPoint shape: a rectangle, rounded rectangle or ellipse with a
 * solid fill and a centred outline, recolourable and resizable. CSS draws the
 * border inside the box and PowerPoint centres a line on the path, so the path
 * is the border box inset by half the border. An outer box-shadow is not mapped
 * to a PowerPoint shadow (its blur differs): the unit becomes the shadow alone
 * as a picture, below the shape. A candidate is rendered in the page the way
 * PowerPoint draws it (an inline SVG: the same path, a centred stroke, the same
 * paints) and compared with the unit's capture without its shadow
 * (`stagedAgrees`); only an agreeing candidate replaces the picture.
 */

import type { RenderPage } from "../browser-verify/render-export.js";
import type { DeckBoxPaint } from "../deck/deck-layer-shape-script.js";
import type {
  DeckLayerPhase,
  DeckLayerRect,
  DeckLayerUnit
} from "../deck/deck-slide-layer-script.js";
import { stagedAgrees } from "./artifact-export-pptx-sources.js";

/**
 * PowerPoint stores a rounded corner as a share of the shorter side in hundred-thousandths, at most half of it.
 * @provenance external
 */
export const ADJ_STEPS = 100_000;
/**
 * The largest corner a rounded rectangle has: half of its shorter side.
 * @provenance external
 */
const ADJ_MAX = ADJ_STEPS / 2;
/**
 * Slack in slide pixels when radii and rects are compared: the browser snaps a box edge to a device pixel.
 * @provenance derived
 */
const NEAR_PX = 0.5;
/**
 * Below this combined opacity a paint is not drawn at all (an 8-bit alpha channel has 0.4 % steps).
 * @provenance external
 */
const INVISIBLE_ALPHA = 0.004;

export type BoxGeometry =
  { kind: "rect" } | { kind: "ellipse" } | { kind: "roundRect"; adj: number };

/** A native shape in slide pixels: its path, and the paints in PowerPoint's terms (transparency in percent). */
export interface BoxShape {
  geometry: BoxGeometry;
  /** The path: the border box inset by half the line (the fill's edge when there is no line). */
  frame: DeckLayerRect;
  fill?: { color: string; transparency: number };
  /** `width` is the line's centred width in slide pixels. */
  line?: { color: string; width: number; transparency: number };
}

const near = (a: number, b: number): boolean => Math.abs(a - b) <= NEAR_PX;
const transparencyOf = (alpha: number): number => Math.round((1 - alpha) * 1000) / 10;

function geometryOf(paint: DeckBoxPaint, frame: DeckLayerRect, inset: number): BoxGeometry | null {
  const { box, radius } = paint;
  const rx = Math.max(0, radius.rx - inset);
  if (radius.rx < NEAR_PX && radius.ry < NEAR_PX) return { kind: "rect" };
  if (near(radius.rx, box.w / 2) && near(radius.ry, box.h / 2)) return { kind: "ellipse" };
  if (!near(radius.rx, radius.ry)) return null;
  if (rx < NEAR_PX) return { kind: "rect" };
  return {
    kind: "roundRect",
    adj: Math.min(ADJ_MAX, Math.round((ADJ_STEPS * rx) / Math.min(frame.w, frame.h)))
  };
}

/** The shape a box paint becomes, or why it cannot be one. */
export function boxShapeOf(paint: DeckBoxPaint): BoxShape | { refused: string } {
  const { box, border, fill, opacity } = paint;
  const lineAlpha = border ? border.alpha * opacity : 0;
  const line = border && lineAlpha >= INVISIBLE_ALPHA ? border : null;
  const fillAlpha = fill ? fill.alpha * opacity : 0;
  const filled = fill && fillAlpha >= INVISIBLE_ALPHA ? fill : null;
  if (!line && !filled) return { refused: "no-paint" };
  const inset = line ? line.width / 2 : border && paint.clip === "padding-box" ? border.width : 0;
  const frame = { x: box.x + inset, y: box.y + inset, w: box.w - 2 * inset, h: box.h - 2 * inset };
  if (!(frame.w > 0 && frame.h > 0)) return { refused: "border-width" };
  const geometry = geometryOf(paint, frame, inset);
  if (!geometry) return { refused: "radius" };
  return {
    geometry,
    frame,
    ...(filled ? { fill: { color: filled.hex, transparency: transparencyOf(fillAlpha) } } : {}),
    ...(line
      ? { line: { color: line.hex, width: line.width, transparency: transparencyOf(lineAlpha) } }
      : {})
  };
}

const number = (value: number): string => String(Math.round(value * 1000) / 1000);
const opacityAttr = (name: string, transparency: number): string =>
  transparency > 0 ? ` ${name}-opacity="${number(1 - transparency / 100)}"` : "";

/** The shape drawn as PowerPoint draws it (same path, centred stroke, same paints) in a viewport of `unit`. */
export function boxShapeSvg(shape: BoxShape, unit: DeckLayerRect): string {
  const { frame, geometry, fill, line } = shape;
  const x = frame.x - unit.x;
  const y = frame.y - unit.y;
  const paints =
    (fill ? ` fill="#${fill.color}"${opacityAttr("fill", fill.transparency)}` : ' fill="none"') +
    (line
      ? ` stroke="#${line.color}" stroke-width="${number(line.width)}"${opacityAttr("stroke", line.transparency)}`
      : "");
  const element =
    geometry.kind === "ellipse"
      ? `<ellipse cx="${number(x + frame.w / 2)}" cy="${number(y + frame.h / 2)}" rx="${number(frame.w / 2)}" ry="${number(frame.h / 2)}"${paints}/>`
      : `<rect x="${number(x)}" y="${number(y)}" width="${number(frame.w)}" height="${number(frame.h)}"${
          geometry.kind === "roundRect"
            ? ` rx="${number((geometry.adj / ADJ_STEPS) * Math.min(frame.w, frame.h))}"`
            : ""
        }${paints}/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${unit.w}" height="${unit.h}" viewBox="0 0 ${unit.w} ${unit.h}">${element}</svg>`;
}

/** A unit's shape and, when it casts an outer shadow, the capture of that shadow alone. */
export interface BoxLayers {
  shape: BoxShape;
  shadow?: Buffer;
}

/**
 * The verified shape of a unit that is one element's own box, or why it stays a
 * picture. `solo` is the unit's capture; `shoot` captures it in a staging
 * phase (shadow only, or everything but the shadow).
 */
export async function resolveBoxShape(
  page: RenderPage,
  unit: DeckLayerUnit,
  solo: Buffer,
  shoot: (phase: DeckLayerPhase) => Promise<Buffer>
): Promise<BoxLayers | { refused: string }> {
  if (!unit.paint) return { refused: unit.paintRefusal ?? "content" };
  const shape = boxShapeOf(unit.paint);
  if ("refused" in shape) return shape;
  const bare = unit.paint.shadow ? await shoot("bare") : solo;
  const spec = {
    svg: Buffer.from(boxShapeSvg(shape, unit), "utf8").toString("base64"),
    opacity: 1
  };
  if (!(await stagedAgrees(page, unit, spec, bare))) return { refused: "differs" };
  return unit.paint.shadow ? { shape, shadow: await shoot("shadow") } : { shape };
}

/** How many units that paint their own box became native shapes, and how many stayed pictures for each reason. */
export interface BoxShapeReport {
  native: number;
  kept: Record<string, number>;
}

/** The report of a deck from the outcomes the slides recorded: "shape", or why a unit stayed a picture. */
export function countBoxOutcomes(outcomes: readonly string[]): BoxShapeReport {
  const kept: Record<string, number> = {};
  for (const outcome of outcomes) if (outcome !== "shape") kept[outcome] = (kept[outcome] ?? 0) + 1;
  return { native: outcomes.filter((outcome) => outcome === "shape").length, kept };
}

/**
 * The picture layers of an editable deck slide. Every unit the layer script
 * plans (`deck-slide-layer-script.ts`) is captured alone as a transparent PNG
 * at its exact rect; a unit whose look depends on what lies behind it
 * (backdrop-filter, blend mode) is captured with that backdrop baked in, cut to
 * the region the unit covers. Layers and the native text boxes are stacked by
 * the browser's paint order. A unit that is only one element's CSS box becomes
 * a native shape, with its outer shadow as the picture below it
 * (`artifact-export-pptx-box-shapes.ts`). A slide whose layers cannot all be
 * captured gets none and stays one background picture.
 */

import { truncate } from "../../utils/text-utils.js";
import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { RenderPage } from "../browser-verify/render-export.js";
import type { SlideChart } from "./artifact-export-pptx-charts.js";
import type { SlideTable } from "./artifact-export-pptx-tables.js";
import {
  resolveBoxShape,
  type BoxLayers,
  type BoxShape
} from "./artifact-export-pptx-box-shapes.js";
import { compactPng } from "./artifact-export-pptx-png.js";
import { resolveLayerSource, type LayerSource } from "./artifact-export-pptx-sources.js";
import {
  DECK_LAYER_API,
  DECK_LAYER_CSS,
  DECK_SLIDE_LAYER_SCRIPT,
  type DeckLayerClip,
  type DeckLayerPhase,
  type DeckLayerUnit,
  type DeckSlideLayers
} from "../deck/deck-slide-layer-script.js";
import type { StackedPart } from "../deck/deck-group-runs.js";
import type { DeckLink } from "../deck/deck-link-script.js";
import type { DeckPlaceholder, DeckTextBox } from "../deck/deck-slide-text-script.js";
import { orderByOverlap, type StackEntry } from "../deck/deck-stack-order.js";

/**
 * Longest description a picture gets; the rest of a long text is cut.
 * @provenance cap
 */
const MAX_ALT_CHARS = 1000;

/**
 * Pixels in the slide's own coordinate space; `key` is the paint position,
 * `parent` the own-paint unit (`id`) whose element contains this one. `image`
 * is the unit's capture at the capture scale (empty when `source` is an
 * original image file, which replaces it); `source` is what the picture embeds
 * instead of the capture, verified against it.
 */
export interface SlideLayer {
  id: number;
  mode: DeckLayerUnit["mode"];
  parent?: number;
  image: Buffer;
  source?: LayerSource;
  /** The part is a native shape, not a picture (`artifact-export-pptx-box-shapes.ts`); `image` is empty. */
  shape?: BoxShape;
  /** The native shape of a card whose shadow is the picture right below it: it sits in the card the shadow heads. */
  onShadow?: boolean;
  /** What the picture says to someone who cannot see it; empty = nothing. */
  alt?: string;
  /** Decorative on evidence (`deck-layer-label-script.ts`); without `alt` and this, the checker flags the picture. */
  decorative?: boolean;
  /** The hyperlink the picture opens. */
  link?: DeckLink;
  /** The element declared itself the picture placeholder of its slide's layout (`data-ph="pic"`). */
  ph?: DeckPlaceholder;
  /** A picture placeholder without a picture: no image, nothing captured. */
  empty?: boolean;
  x: number;
  y: number;
  w: number;
  h: number;
  key: number;
}

export interface SlideLayerCapture {
  layers: SlideLayer[];
  /** Text box index → paint key. */
  textKeys: Record<string, number>;
  /** Text box index → the own-paint unit containing it. */
  textParents: Record<string, number>;
  /** One entry per unit that paints its own box: "shape", or why it stayed a picture. */
  boxOutcomes: string[];
  /** Native chart index → paint key and enclosing card. */
  charts: DeckSlideLayers["charts"];
  /** Native table index → paint key and enclosing card. */
  tables: DeckSlideLayers["tables"];
}

/** Makes the layer script and its staging CSS available in the page; the slide count. */
export async function installLayerScript(page: RenderPage): Promise<number> {
  await page.addStyleTag({ content: DECK_LAYER_CSS });
  return Number(await page.evaluate(DECK_SLIDE_LAYER_SCRIPT));
}

async function shoot(
  page: RenderPage,
  id: number,
  phase: DeckLayerPhase,
  omitBackground: boolean
): Promise<Buffer> {
  const clip = await page.evaluate<DeckLayerClip>(
    `${DECK_LAYER_API}.show(${id}, ${JSON.stringify(phase)})`
  );
  return page.screenshot({ type: "png", clip, omitBackground });
}

/** The backdrop-baked picture of a unit: the page as it looks, kept where the unit paints anything. */
async function bakeLayer(composite: Buffer, coverage: Buffer): Promise<Buffer | null> {
  const { default: sharp } = await import("sharp");
  const base = await sharp(composite).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const cover = await sharp(coverage).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (base.info.width !== cover.info.width || base.info.height !== cover.info.height) return null;
  const out = Buffer.from(base.data);
  for (let i = 3; i < out.length; i += 4) out[i] = cover.data[i]! > 0 ? 255 : 0;
  return sharp(out, { raw: { width: base.info.width, height: base.info.height, channels: 4 } })
    .png()
    .toBuffer();
}

/** The layers of one unit that is a native shape: its shadow picture first (it heads the card), then the shape. */
async function shapeLayers(unit: DeckLayerUnit, boxed: BoxLayers): Promise<SlideLayer[]> {
  const { shape, shadow } = boxed;
  const common = {
    id: unit.id,
    mode: unit.mode,
    ...(unit.parent === undefined ? {} : { parent: unit.parent }),
    key: unit.key
  };
  const paint = unit.paint!.box;
  return [
    ...(shadow
      ? [
          {
            ...common,
            image: await compactPng(shadow),
            decorative: true,
            x: unit.x,
            y: unit.y,
            w: unit.w,
            h: unit.h
          }
        ]
      : []),
    {
      ...common,
      ...(shadow && unit.mode === "own" ? { onShadow: true } : {}),
      image: Buffer.alloc(0),
      shape,
      ...(unit.alt ? { alt: truncate(unit.alt, MAX_ALT_CHARS, "…") } : {}),
      ...(unit.decorative ? { decorative: true } : {}),
      ...(unit.link ? { link: unit.link } : {}),
      ...paint
    }
  ];
}

/** The layer of a picture placeholder with no picture: its frame and nothing captured. */
const slotLayer = (unit: DeckLayerUnit): SlideLayer => ({
  id: unit.id,
  mode: unit.mode,
  ...(unit.parent === undefined ? {} : { parent: unit.parent }),
  image: Buffer.alloc(0),
  empty: true,
  ...(unit.ph ? { ph: unit.ph } : {}),
  x: unit.x,
  y: unit.y,
  w: unit.w,
  h: unit.h,
  key: unit.key
});

/** The layers of one unit, and what became of its box paint ("shape" or why it stayed a picture; none when it never was one). */
async function unitLayers(
  page: RenderPage,
  unit: DeckLayerUnit
): Promise<{ layers: SlideLayer[]; outcome?: string } | null> {
  if (unit.slot) return { layers: [slotLayer(unit)] };
  const image = unit.bake
    ? await bakeLayer(
        await shoot(page, unit.id, "composite", false),
        await shoot(page, unit.id, "mask", true)
      )
    : await shoot(page, unit.id, "solo", true);
  if (!image) return null;
  const boxed =
    unit.paint || unit.paintRefusal
      ? await resolveBoxShape(page, unit, image, (phase) => shoot(page, unit.id, phase, true))
      : undefined;
  if (boxed && !("refused" in boxed)) {
    return { layers: await shapeLayers(unit, boxed), outcome: "shape" };
  }
  const source = await resolveLayerSource(page, unit, image);
  const layer: SlideLayer = {
    id: unit.id,
    mode: unit.mode,
    ...(unit.parent === undefined ? {} : { parent: unit.parent }),
    image: source?.kind === "raster" ? Buffer.alloc(0) : await compactPng(image),
    ...(source ? { source } : {}),
    ...(unit.alt ? { alt: truncate(unit.alt, MAX_ALT_CHARS, "…") } : {}),
    ...(unit.decorative ? { decorative: true } : {}),
    ...(unit.link ? { link: unit.link } : {}),
    ...(unit.ph ? { ph: unit.ph } : {}),
    x: unit.x,
    y: unit.y,
    w: unit.w,
    h: unit.h,
    key: unit.key
  };
  return { layers: [layer], ...(boxed ? { outcome: boxed.refused } : {}) };
}

/**
 * The layers of one slide, committed (hidden from the background capture) only
 * when every unit was captured; null when the slide gets none.
 */
export async function captureSlideLayers(
  page: RenderPage,
  index: number,
  giveUpAt: number
): Promise<SlideLayerCapture | null> {
  const plan = await page.evaluate<DeckSlideLayers>(`${DECK_LAYER_API}.slide(${index})`);
  if (plan.failed || plan.units.length === 0) return null;
  const layers: SlideLayer[] = [];
  const boxOutcomes: string[] = [];
  try {
    for (const unit of plan.units) {
      if (Date.now() > giveUpAt) return null;
      const made = await unitLayers(page, unit);
      if (!made) return null;
      layers.push(...made.layers);
      if (made.outcome) boxOutcomes.push(made.outcome);
    }
    await page.evaluate(`${DECK_LAYER_API}.commit()`);
    return {
      layers,
      boxOutcomes,
      textKeys: plan.textKeys,
      textParents: plan.textParents,
      charts: plan.charts,
      tables: plan.tables
    };
  } catch (error) {
    noteSuppressedError("artifact-export-pptx-layers.layers", error, "best-effort");
    return null;
  } finally {
    await page.evaluate(`${DECK_LAYER_API}.clear()`).catch((error: unknown) => {
      noteSuppressedError("artifact-export-pptx-layers.layers-clear", error, "best-effort");
    });
  }
}

export type SlidePart =
  { layer: SlideLayer } | { box: DeckTextBox } | { chart: SlideChart } | { table: SlideTable };

/** The pixel frame of a part. */
export const partFrame = (part: SlidePart) =>
  "layer" in part
    ? part.layer
    : "box" in part
      ? part.box
      : "chart" in part
        ? part.chart
        : part.table;

/** Paint position and enclosing card the layer plan found for each native object (chart or table). */
export function placeNatives(
  natives: ReadonlyArray<{ id: number; key?: number; parent?: number }>,
  placed: Record<string, { key: number | null; parent?: number }>
): void {
  for (const native of natives) {
    const place = placed[String(native.id)];
    if (!place) continue;
    if (place.key !== null) native.key = place.key;
    if (place.parent !== undefined) native.parent = place.parent;
  }
}

/** The placeholder a part is, if it is one: a text box or a picture that fills a placeholder of its slide's layout. */
export const partPlaceholder = (part: SlidePart): DeckPlaceholder | undefined =>
  "box" in part ? part.box.ph : "layer" in part ? part.layer.ph : undefined;

/** The card a part heads (own-paint layers only) and the card enclosing it; a placeholder is the slide's own and sits in no card. */
export function slidePartCard(part: SlidePart): StackedPart {
  if (partPlaceholder(part)) return {};
  if ("layer" in part && part.layer.onShadow) return { parent: part.layer.id };
  return "layer" in part
    ? { id: part.layer.mode === "own" ? part.layer.id : undefined, parent: part.layer.parent }
    : {
        parent:
          "box" in part ? part.box.parent : "chart" in part ? part.chart.parent : part.table.parent
      };
}

/** A part as the groups see it: a placeholder cannot be in a group (PowerPoint refuses it), but it still names the card the DOM put it in. */
export function slidePartGroupCard(part: SlidePart): StackedPart {
  if (!partPlaceholder(part)) return slidePartCard(part);
  const parent = "box" in part ? part.box.parent : "layer" in part ? part.layer.parent : undefined;
  return { parent, loose: true };
}

function stackEntry(part: SlidePart): StackEntry {
  const { x, y, w, h } = partFrame(part);
  return { x, y, w, h, ...slidePartCard(part) };
}

/**
 * Layers, text boxes and native charts and tables bottom to top: the browser's
 * paint order (a text box, chart or table without a paint key sits on top, a
 * layer wins a tie), reordered only among parts that do not overlap so that
 * cards stay whole (`deck-stack-order.ts`).
 */
export function stackSlideParts(
  layers: readonly SlideLayer[],
  boxes: readonly DeckTextBox[],
  charts: readonly SlideChart[] = [],
  tables: readonly SlideTable[] = []
): SlidePart[] {
  const keyed = [
    ...layers.map((layer) => ({ key: layer.key, part: { layer } })),
    ...boxes.map((box) => ({ key: box.paintKey ?? Infinity, part: { box } })),
    ...charts.map((chart) => ({ key: chart.key ?? Infinity, part: { chart } })),
    ...tables.map((table) => ({ key: table.key ?? Infinity, part: { table } }))
  ];
  const painted = keyed
    .sort((a, b) => (a.key === b.key ? 0 : a.key < b.key ? -1 : 1))
    .map((entry) => entry.part);
  return orderByOverlap(painted.map(stackEntry)).map((index) => painted[index]!);
}

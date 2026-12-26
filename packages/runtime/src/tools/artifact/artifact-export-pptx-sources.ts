/**
 * The best faithful source of an editable deck's picture layer. A layer is a
 * screenshot of its unit; when the unit is exactly one image file, one inline
 * svg or one box tinting an svg file through a mask, the original (or a
 * self-contained svg with the screenshot as fallback)
 * is sharper and smaller, and PowerPoint can recolour / convert the svg. A
 * candidate is built from what the page reports (`deck-layer-source-script.ts`),
 * then rendered in the page where the unit is, with only the properties a
 * PowerPoint picture has (placement, crop, corner geometry, transparency), and
 * compared with the unit's own capture; it is embedded only when the two agree
 * (`stagedAgrees`, also the check of a native shape, `artifact-export-pptx-box-shapes.ts`).
 */

import { noteSuppressedError } from "../../utils/unknown-error.js";
import type { RenderPage } from "../browser-verify/render-export.js";
import {
  DECK_LAYER_API,
  type DeckLayerGeometry,
  type DeckLayerRect,
  type DeckLayerOrigin,
  type DeckLayerUnit
} from "../deck/deck-slide-layer-script.js";

/**
 * Device scale of every capture: a slide is 1920 CSS px wide and shows on a
 * 3840 px wide screen (a retina display, a projector) without going soft.
 * @provenance design
 */
export const CAPTURE_SCALE = 2;

/**
 * PowerPoint stores a crop as an integer in hundred-thousandths of the picture.
 * @provenance external
 */
export const CROP_STEPS = 100_000;
/**
 * How far a picture's frame may sit from its unit's integer rect: both edges
 * of the unit are rounded outward, so one pixel each.
 * @provenance derived
 */
const PLACEMENT_SLACK_PX = 2;
/**
 * Quality of a JPEG shrunk to the displayed size: visually lossless for photos.
 * @provenance design
 */
const JPEG_QUALITY = 90;
/**
 * A channel counts as different when it differs by more than this many of 255
 * levels: past the anti-aliasing and resampling noise of two renders of the
 * same picture: the exact mappings of `MAX_DIFFERING_SHARE` show 0.0006 % of the
 * pixels above it at most.
 * @provenance calibrated
 */
const LEVEL_STEP = 32;
/**
 * The share of pixels that may differ between a candidate and the unit's
 * capture. Measured with the fixtures of `artifact-export-pptx-sources.test.ts`:
 * exact mappings (cover, contain, circular, rounded, translucent, an svg icon) differ
 * in at most 0.0006 % of the pixels; a crop panned by 2 %, a missed 40 px corner,
 * a 3 px shift, a lost opacity, a lost stroke or a stretched svg differ in 0.9 %
 * and more. Native box shapes agree to the pixel (0 to 0.0005 %) except where a
 * translucent border leaves the outer half of the outline without the fill the
 * page paints under it: a 836 x 287 card differs in 0.48 %, a 229 x 32 pill in 3.5 %.
 * @provenance calibrated
 */
export const MAX_DIFFERING_SHARE = 0.005;

export interface Crop {
  l: number;
  t: number;
  r: number;
  b: number;
}

/** An original image file placed as the page placed it. */
export interface RasterSource {
  kind: "raster";
  bytes: Buffer;
  format: "png" | "jpeg" | "gif";
  frame: DeckLayerRect;
  crop: Crop;
  geometry: DeckLayerGeometry;
  /** PowerPoint's picture transparency, 0 to 100. */
  transparency: number;
}

/** A self-contained svg; the layer's screenshot stays its fallback picture. */
export interface SvgSource {
  kind: "svg";
  svg: string;
  transparency: number;
}

export type LayerSource = RasterSource | SvgSource;

type ImageSource = Extract<DeckLayerOrigin, { kind: "img" }>;

const transparencyOf = (opacity: number): number => Math.round((1 - opacity) * 100);
const quantize = (fraction: number): number =>
  Math.round(Math.max(0, fraction) * CROP_STEPS) / CROP_STEPS;

/**
 * Whether svg text stands alone: no script, no foreign content, and no
 * reference to anything but an element of itself or a data URI.
 */
export function svgSelfContained(svg: string): boolean {
  return (
    /<svg[\s>]/i.test(svg) &&
    !/<script|<foreignObject|<!ENTITY|@import/i.test(svg) &&
    !/\bhref\s*=\s*["'](?!#|data:)/i.test(svg) &&
    !/url\(\s*["']?(?!#|data:)/i.test(svg)
  );
}

const looksLikeSvg = (bytes: Buffer): boolean => /<svg[\s>]/i.test(bytes.toString("utf8", 0, 4096));

/** The share of pixels whose colour over a mid-grey ground differs by more than LEVEL_STEP in some channel. */
export async function differingShare(a: Buffer, b: Buffer): Promise<number> {
  const { default: sharp } = await import("sharp");
  const [left, right] = await Promise.all(
    [a, b].map((png) => sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true }))
  );
  if (left!.info.width !== right!.info.width || left!.info.height !== right!.info.height) return 1;
  const over = (data: Buffer, at: number, channel: number): number =>
    (data[at + channel]! * data[at + 3]! + 128 * (255 - data[at + 3]!)) / 255;
  let differing = 0;
  for (let at = 0; at < left!.data.length; at += 4) {
    for (let channel = 0; channel < 3; channel += 1) {
      if (Math.abs(over(left!.data, at, channel) - over(right!.data, at, channel)) > LEVEL_STEP) {
        differing += 1;
        break;
      }
    }
  }
  return differing / (left!.data.length / 4);
}

async function fetchImageBytes(page: RenderPage, id: number): Promise<Buffer | null> {
  const fetched = await page.evaluate<{
    base64: string;
  } | null>(`${DECK_LAYER_API}.bytes(${id})`);
  return fetched ? Buffer.from(fetched.base64, "base64") : null;
}

/** An svg file shown at its box fills the unit as it is; anything cropped, placed or rounded stays a screenshot. */
function svgFromFile(bytes: Buffer, unit: DeckLayerUnit, source: ImageSource): SvgSource | null {
  const frame = source.frame;
  const fills =
    source.geometry.kind === "rect" &&
    Math.abs(frame.w - unit.w) <= PLACEMENT_SLACK_PX &&
    Math.abs(frame.h - unit.h) <= PLACEMENT_SLACK_PX &&
    Object.values(source.crop).every((cut) => cut < 0.001);
  const svg = bytes.toString("utf8").replace(/^\uFEFF/, "");
  return fills && svgSelfContained(svg)
    ? { kind: "svg", svg, transparency: transparencyOf(source.opacity) }
    : null;
}

/** The file's bytes, shrunk when it carries more pixels than the capture scale can show. */
async function sizedBytes(bytes: Buffer, format: RasterSource["format"], shown: number) {
  const { default: sharp } = await import("sharp");
  const cap = Math.ceil(shown * CAPTURE_SCALE);
  const meta = await sharp(bytes).metadata();
  if (format === "gif" || !meta.width || meta.width <= cap) return bytes;
  const resized = sharp(bytes).resize({ width: cap });
  return format === "jpeg"
    ? resized.jpeg({ quality: JPEG_QUALITY }).toBuffer()
    : resized.png().toBuffer();
}

async function rasterFromFile(bytes: Buffer, source: ImageSource): Promise<RasterSource | null> {
  const { default: sharp } = await import("sharp");
  const meta = await sharp(bytes).metadata();
  const format = meta.format;
  // The browser turns a photo by its EXIF orientation and an animated file stands on its first frame; PowerPoint does neither.
  if (format !== "png" && format !== "jpeg" && format !== "gif") return null;
  if ((meta.pages ?? 1) > 1 || (meta.orientation ?? 1) > 1 || !source.natural) return null;
  const crop = {
    l: quantize(source.crop.l),
    t: quantize(source.crop.t),
    r: quantize(source.crop.r),
    b: quantize(source.crop.b)
  };
  if (crop.l + crop.r >= 1 || crop.t + crop.b >= 1) return null;
  const shown = source.frame.w / (1 - crop.l - crop.r);
  return {
    kind: "raster",
    bytes: await sizedBytes(bytes, format, shown),
    format,
    frame: source.frame,
    crop,
    geometry: source.geometry,
    transparency: transparencyOf(source.opacity)
  };
}

async function candidateOf(
  page: RenderPage,
  unit: DeckLayerUnit,
  source: DeckLayerOrigin
): Promise<LayerSource | null> {
  if (source.kind !== "img") {
    const svg = await page.evaluate<string | null>(`${DECK_LAYER_API}.svg(${unit.id})`);
    return svg && svgSelfContained(svg)
      ? { kind: "svg", svg, transparency: transparencyOf(source.opacity) }
      : null;
  }
  const bytes = await fetchImageBytes(page, unit.id);
  if (!bytes) return null;
  return looksLikeSvg(bytes) ? svgFromFile(bytes, unit, source) : rasterFromFile(bytes, source);
}

/** A staged candidate (`spec`, see `stage` in the layer script) rendered alone where the unit is, against the unit's capture. */
export async function stagedAgrees(
  page: RenderPage,
  unit: DeckLayerUnit,
  spec: object,
  capture: Buffer
): Promise<boolean> {
  const clip = await page.evaluate(`${DECK_LAYER_API}.stage(${unit.id}, ${JSON.stringify(spec)})`);
  const staged = await page.screenshot({
    type: "png",
    clip: clip as { x: number; y: number; width: number; height: number },
    omitBackground: true
  });
  return (await differingShare(capture, staged)) <= MAX_DIFFERING_SHARE;
}

/** The candidate as only a PowerPoint picture can show it (placement, crop, corner geometry, transparency), against the unit's capture. */
function agreesWithCapture(
  page: RenderPage,
  unit: DeckLayerUnit,
  candidate: LayerSource,
  capture: Buffer
): Promise<boolean> {
  const opacity = 1 - candidate.transparency / 100;
  const spec =
    candidate.kind === "svg"
      ? { svg: Buffer.from(candidate.svg, "utf8").toString("base64"), opacity }
      : { frame: candidate.frame, crop: candidate.crop, geometry: candidate.geometry, opacity };
  return stagedAgrees(page, unit, spec, capture);
}

/**
 * The verified source of a unit that is one image or one svg, or null when the
 * unit stays a screenshot (not reproducible as a picture, a file the page
 * could not hand over, or a candidate that does not match its capture).
 */
export async function resolveLayerSource(
  page: RenderPage,
  unit: DeckLayerUnit,
  capture: Buffer
): Promise<LayerSource | null> {
  if (!unit.origin || unit.bake) return null;
  try {
    const candidate = await candidateOf(page, unit, unit.origin);
    return candidate && (await agreesWithCapture(page, unit, candidate, capture))
      ? candidate
      : null;
  } catch (error) {
    noteSuppressedError("artifact-export-pptx-sources.layer-source", error, "best-effort");
    return null;
  }
}

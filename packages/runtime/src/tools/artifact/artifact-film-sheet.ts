/**
 * One contact sheet of a film's stills: the frames tiled in time order, each labelled with its time
 * in seconds, as a single image a vision turn can read. Composed on the same Chromium owner as the
 * stills themselves (labels need a font; no second rendering path). On a page with a stage the tiles
 * are cropped to it, so a tile is the stage the author's pixel numbers refer to, not the viewport
 * with letterbox bars around it.
 */

import type { StageBox } from "./artifact-motion-frames.js";
import type { FilmStill } from "./artifact-stills.js";

/** @provenance design */
const TILE_WIDTH_WIDE = 560;
/** @provenance design */
const TILE_WIDTH_NARROW = 440;
/** @provenance design */
const GUTTER = 14;
/** @provenance design */
const LABEL_HEIGHT = 26;
/** @provenance design */
const TILE_JPEG_QUALITY = 82;

/** Columns for `count` tiles: up to four sit in two columns, more in three (the sheet stays near 1400 px wide). */
export function sheetColumns(count: number): number {
  if (count <= 1) return 1;
  return count <= 4 ? 2 : 3;
}

function timeLabel(seconds: number): string {
  return `${Number(seconds.toFixed(2))} s`;
}

/** The sheet's markup: a grid of captioned tiles (exported for tests). */
export function filmSheetHtml(
  tiles: ReadonlyArray<{ at: number; jpeg: Buffer }>,
  frame: { width: number; height: number }
): { html: string; width: number; tileHeight: number } {
  const columns = sheetColumns(tiles.length);
  const tileWidth = columns >= 3 ? TILE_WIDTH_NARROW : TILE_WIDTH_WIDE;
  const tileHeight = Math.round((tileWidth * frame.height) / frame.width);
  const cells = tiles
    .map(
      ({ at, jpeg }) =>
        `<figure><figcaption>${timeLabel(at)}</figcaption><img alt="" src="data:image/jpeg;base64,${jpeg.toString("base64")}"></figure>`
    )
    .join("");
  const html = `<!doctype html><meta charset="utf-8"><style>
html,body{margin:0;background:#161616}
.grid{display:grid;grid-template-columns:repeat(${columns},${tileWidth}px);gap:${GUTTER}px;padding:${GUTTER}px;width:max-content}
figure{margin:0}
img{display:block;width:${tileWidth}px;height:${tileHeight}px;outline:1px solid #555}
figcaption{height:${LABEL_HEIGHT}px;color:#fff;font:600 20px/${LABEL_HEIGHT}px system-ui,sans-serif}
</style><div class="grid">${cells}</div>`;
  return { html, width: columns * tileWidth + (columns + 1) * GUTTER, tileHeight };
}

export interface CropRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The stage's rectangle inside an image of the viewport, whole pixels; null when there is no stage or it fills the image. */
export function stageCrop(
  stage: StageBox | null | undefined,
  image: { width: number; height: number }
): CropRect | null {
  if (!stage) return null;
  const left = Math.max(0, Math.round(stage.x));
  const top = Math.max(0, Math.round(stage.y));
  const width = Math.min(image.width, Math.round(stage.x + stage.w)) - left;
  const height = Math.min(image.height, Math.round(stage.y + stage.h)) - top;
  if (width < 2 || height < 2) return null;
  return width >= image.width && height >= image.height ? null : { left, top, width, height };
}

/** The stills as one labelled PNG sheet, cropped to `stage` when given; null when Chromium is unavailable. */
export async function composeFilmSheet(
  stills: readonly FilmStill[],
  frame: { width: number; height: number },
  stage?: StageBox | null
): Promise<Buffer | null> {
  if (stills.length === 0) return null;
  const { default: sharp } = await import("sharp");
  const columns = sheetColumns(stills.length);
  const tileWidth = columns >= 3 ? TILE_WIDTH_NARROW : TILE_WIDTH_WIDE;
  const first = await sharp(stills[0]!.png).metadata();
  const crop = stageCrop(stage, {
    width: first.width ?? frame.width,
    height: first.height ?? frame.height
  });
  const tiles = await Promise.all(
    stills.map(async ({ at, png }) => ({
      at,
      jpeg: await (crop ? sharp(png).extract(crop) : sharp(png))
        .resize({ width: tileWidth })
        .jpeg({ quality: TILE_JPEG_QUALITY })
        .toBuffer()
    }))
  );
  const sheet = filmSheetHtml(tiles, crop ? { width: crop.width, height: crop.height } : frame);
  const { withArtifactPage } = await import("../browser-verify/render-export.js");
  return withArtifactPage(
    sheet.html,
    { width: sheet.width, height: sheet.tileHeight + LABEL_HEIGHT + 2 * GUTTER, scale: 1 },
    async (page, load) => {
      await load();
      return page.screenshot({ type: "png", fullPage: true });
    }
  );
}

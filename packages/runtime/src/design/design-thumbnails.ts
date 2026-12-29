import { readdirSync, readFileSync, statSync, unlinkSync } from "node:fs";
import path from "node:path";

import { rasterizeDeckSlides, rasterizeHtml } from "../tools/browser-verify/render-export.js";
import { sha256 } from "../tools/artifact/design-content-key.js";
import { readPageDeckSlideNotes } from "../tools/artifact/design-deck-notes.js";
import { DESIGN_DEVICE_PRESETS, type DesignDevice } from "../contracts/design-devices.js";
import { openHarnessOwnedDirSync } from "../utils/harness-fs.js";
import { writeFileAtomic } from "../utils/atomic-write.js";
import { noteSuppressedError } from "../utils/unknown-error.js";
import { isRecord } from "../utils/unknown-record.js";

/**
 * Thumbnails of single design pages for the variant grid (A/B/C side by side).
 * Rendered on request like project covers (`design-cover.ts`) and cached next
 * to the page in `.mokun/thumbs/` per page version, so an unchanged variant is
 * never rendered twice. The hidden folder keeps them out of the preview list.
 */

/** Same desktop viewport as covers; stored 768 px wide — a board tile at 2×. */
const THUMB_VIEWPORT = { width: 1280, height: 800 };
const THUMB_SCALE = 768 / THUMB_VIEWPORT.width;

/**
 * A phone or tablet thumbnail is stored at most this wide (a phone at twice its CSS size).
 * @provenance design
 */
const DEVICE_THUMB_MAX_WIDTH = 780;

type Raster = typeof rasterizeHtml;

/** The viewport and scale a device's thumbnail is rendered at; the desktop shape for `fit`, `desktop` and none. */
function thumbShape(device: DesignDevice | undefined): {
  viewport: { width: number; height: number };
  scale: number;
  suffix: string;
} {
  if (device === "phone" || device === "tablet") {
    const { width, height } = DESIGN_DEVICE_PRESETS[device];
    return {
      viewport: { width, height },
      scale: Math.min(2, DEVICE_THUMB_MAX_WIDTH / width),
      suffix: `.${device}`
    };
  }
  return { viewport: THUMB_VIEWPORT, scale: THUMB_SCALE, suffix: "" };
}

/** The per-page cache folder, relative to the page's folder. */
const THUMB_DIR = ".mokun/thumbs";

function cachePaths(pageAbs: string, suffix: string): { image: string; key: string } {
  const dir = path.join(path.dirname(pageAbs), THUMB_DIR);
  const name = path.basename(pageAbs);
  return {
    image: path.join(dir, `${name}${suffix}.jpg`),
    key: path.join(dir, `${name}${suffix}.json`)
  };
}

function readKey(file: string): string | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(file, "utf8"));
    return isRecord(parsed) && typeof parsed.key === "string" ? parsed.key : null;
  } catch (error) {
    noteSuppressedError("design-thumbnails.read-key", error, "probe");
    return null;
  }
}

/**
 * The page's thumbnail as base64 JPEG, rendering it when the page changed; null without Chromium or
 * when the page cannot be read or rendered. A `phone` or `tablet` page is laid out at that device's
 * size (the design board's page elements); anything else at the desktop viewport.
 */
export async function designPageThumbnail(
  pageAbs: string,
  raster: Raster = rasterizeHtml,
  device?: DesignDevice
): Promise<string | null> {
  let key: string;
  try {
    const stat = statSync(pageAbs);
    key = `${stat.mtimeMs}:${stat.size}`;
  } catch (error) {
    noteSuppressedError("design-thumbnails.stat", error, "probe");
    return null;
  }
  const shape = thumbShape(device);
  // A picture stored at another size is not this one.
  key = `${key}:${shape.scale}`;
  const cache = cachePaths(pageAbs, shape.suffix);
  if (readKey(cache.key) === key) {
    try {
      return readFileSync(cache.image).toString("base64");
    } catch (error) {
      noteSuppressedError("design-thumbnails.read-image", error, "probe");
    }
  }
  let jpeg: Buffer | null;
  try {
    jpeg = await raster(readFileSync(pageAbs, "utf8"), {
      ...shape.viewport,
      scale: shape.scale,
      type: "jpeg",
      quality: 70,
      baseDir: path.dirname(pageAbs)
    });
  } catch (error) {
    noteSuppressedError("design-thumbnails.render", error, "best-effort");
    return null;
  }
  if (!jpeg) return null;
  try {
    openHarnessOwnedDirSync(path.dirname(pageAbs), THUMB_DIR);
    writeFileAtomic(cache.image, jpeg, { durable: false });
    writeFileAtomic(cache.key, JSON.stringify({ key }), { durable: false });
  } catch (error) {
    noteSuppressedError("design-thumbnails.write-cache", error, "best-effort");
  }
  return jpeg.toString("base64");
}

/** A slide thumbnail is rendered on the stage's 16:9 design canvas and stored this wide. */
const DECK_VIEWPORT = { width: 1920, height: 1080 };
/** @provenance design */
const DECK_THUMB_WIDTH = 320;

/**
 * Slides shot in one page load; the rest of a longer deck follows in further loads.
 * @provenance cap
 */
const MAX_SLIDES_PER_RENDER = 60;

type DeckRaster = typeof rasterizeDeckSlides;
type DeckSlide = { index: number; hash: string };

const deckImage = (pageAbs: string, hash: string): string =>
  path.join(path.dirname(pageAbs), THUMB_DIR, `${path.basename(pageAbs)}.slide-${hash}.jpg`);

function readDeckImage(pageAbs: string, hash: string): Buffer | null {
  try {
    return readFileSync(deckImage(pageAbs, hash));
  } catch (error) {
    noteSuppressedError("design-thumbnails.read-slide", error, "probe");
    return null;
  }
}

/** Writes the new pictures and drops the page's pictures of slides no longer in the deck. */
function storeDeckImages(pageAbs: string, fresh: Map<string, Buffer>, live: Set<string>): void {
  try {
    openHarnessOwnedDirSync(path.dirname(pageAbs), THUMB_DIR);
    for (const [hash, jpeg] of fresh) {
      writeFileAtomic(deckImage(pageAbs, hash), jpeg, { durable: false });
    }
    const dir = path.join(path.dirname(pageAbs), THUMB_DIR);
    const prefix = `${path.basename(pageAbs)}.slide-`;
    for (const name of readdirSync(dir)) {
      if (!name.startsWith(prefix) || !name.endsWith(".jpg")) continue;
      if (!live.has(name.slice(prefix.length, -".jpg".length))) unlinkSync(path.join(dir, name));
    }
  } catch (error) {
    noteSuppressedError("design-thumbnails.write-slides", error, "best-effort");
  }
}

/** Page versions being rendered right now: a second request for the same version waits for that render. */
const deckRenders = new Map<string, Promise<Map<string, Buffer> | null>>();

/** Renders the slides without a cached picture in one page load, `first` leading; null when nothing could be rendered. */
async function renderMissingSlides(
  pageAbs: string,
  html: string,
  slides: readonly DeckSlide[],
  first: DeckSlide,
  raster: DeckRaster
): Promise<Map<string, Buffer> | null> {
  const flight = `${pageAbs}\0${sha256(html)}`;
  const running = deckRenders.get(flight);
  if (running) return running;
  const render = (async () => {
    const byHash = new Map<string, number>();
    for (const slide of [first, ...slides]) {
      if (!byHash.has(slide.hash) && !readDeckImage(pageAbs, slide.hash)) {
        byHash.set(slide.hash, slide.index);
      }
    }
    const missing = [...byHash].slice(0, MAX_SLIDES_PER_RENDER);
    if (missing.length === 0) return new Map<string, Buffer>();
    const shots = await raster(html, {
      ...DECK_VIEWPORT,
      scale: DECK_THUMB_WIDTH / DECK_VIEWPORT.width,
      quality: 70,
      baseDir: path.dirname(pageAbs),
      indices: missing.map(([, index]) => index)
    });
    if (!shots) return null;
    const fresh = new Map<string, Buffer>();
    for (const [hash, index] of missing) {
      const jpeg = shots.get(index);
      if (jpeg) fresh.set(hash, jpeg);
    }
    storeDeckImages(pageAbs, fresh, new Set(slides.map((slide) => slide.hash)));
    return fresh;
  })()
    .catch((error: unknown) => {
      noteSuppressedError("design-thumbnails.render-slides", error, "best-effort");
      return null;
    })
    .finally(() => deckRenders.delete(flight));
  deckRenders.set(flight, render);
  return render;
}

/**
 * The picture of slide `index` of a deck page as base64 JPEG. Pictures are cached per slide picture
 * hash (`design-deck-picture-key.ts`), so an edit of a slide re-renders only that slide and a reorder
 * none; every missing slide of the deck comes out of the same page load. Null without Chromium, for an
 * unreadable page or an index beyond the deck. `hash` is the one the caller files the picture under:
 * the slide that has it is drawn wherever it stands now; when none has, the slide now at `index`.
 */
export async function designDeckThumbnail(
  pageAbs: string,
  index: number,
  raster: DeckRaster = rasterizeDeckSlides,
  hash?: string
): Promise<string | null> {
  let html: string;
  let slides: DeckSlide[];
  try {
    html = readFileSync(pageAbs, "utf8");
    slides = readPageDeckSlideNotes(pageAbs, html);
  } catch (error) {
    noteSuppressedError("design-thumbnails.read-deck", error, "probe");
    return null;
  }
  const wanted = slides.find((slide) => slide.hash === hash) ?? slides[index];
  if (!wanted) return null;
  try {
    for (;;) {
      const cached = readDeckImage(pageAbs, wanted.hash);
      if (cached) return cached.toString("base64");
      const fresh = await renderMissingSlides(pageAbs, html, slides, wanted, raster);
      const shot = fresh?.get(wanted.hash);
      if (shot) return shot.toString("base64");
      // A render that made progress but left this slide out (the per-render cap) is followed by another.
      if (!fresh || fresh.size === 0)
        return readDeckImage(pageAbs, wanted.hash)?.toString("base64") ?? null;
    }
  } catch (error) {
    noteSuppressedError("design-thumbnails.deck", error, "best-effort");
    return null;
  }
}

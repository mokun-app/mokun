import { OoxmlPackage } from "../tools/office-edit/ooxml-package.js";
import { keepSlides } from "../tools/office-edit/pptx-slide-list.js";
import { noteSuppressedError, unknownErrorMessage } from "../utils/unknown-error.js";
import { designWarning, type DesignWarning } from "./design-warning.js";
import {
  REFERENCE_PICTURE_LONG_EDGE,
  renderPackagePages,
  type RenderDeckPages
} from "./design-system-office-render.js";

/**
 * A picture of each shown slide of a sample deck. A deck renders whole only
 * when it is small: a large one times out in the Office renderer. So the
 * slides go through in batches, each a copy of the package that keeps only its
 * own slides (the others leave the slide list and the presentation's
 * relationships, what names or describes slides goes with them, and every part
 * nothing reaches any more is dropped), through the one render path of the layout
 * pictures (`design-system-office-render.ts`). A batch that cannot render
 * leaves its slides without a picture and adds one warning; the import goes on.
 */

/**
 * Slides per rendered batch: a batch finishes within the renderer's time limit
 * on a deck with charts and pictures, and a failed batch costs few slides.
 * @provenance design
 */
export const SLIDE_PICTURE_BATCH = 10;

/**
 * JPEG quality of a slide picture: a reference beside its snippet, mostly
 * photos and flat art on an opaque slide, where PNG is several times larger.
 * @provenance design
 */
const SLIDE_PICTURE_QUALITY = 80;

/** A rendered page as the JPEG a component keeps: flattened on white, since a slide page has no transparency to keep. */
async function slideJpeg(png: Uint8Array): Promise<Uint8Array> {
  const { default: sharp } = await import("sharp");
  const jpeg = await sharp(png)
    .flatten({ background: "#ffffff" })
    .jpeg({ quality: SLIDE_PICTURE_QUALITY, mozjpeg: true })
    .toBuffer();
  return new Uint8Array(jpeg);
}

const TEMPLATE_MAIN = /presentationml\.template\.main\+xml/;

export interface SlidePictures {
  /** 0-based index into the requested slides → JPEG. */
  pictures: Map<number, Uint8Array>;
  warnings: DesignWarning[];
}

/** A copy of the package that keeps only the given slide parts, typed as a presentation. */
export async function slideSubsetDeck(
  original: Uint8Array,
  keep: readonly string[]
): Promise<Buffer> {
  const pkg = await OoxmlPackage.open(original);
  const kept = new Set(keep);
  keepSlides(pkg, (slide) => kept.has(slide));
  const types = pkg.text("[Content_Types].xml") ?? "";
  if (TEMPLATE_MAIN.test(types)) {
    pkg.setText(
      "[Content_Types].xml",
      types.replace(TEMPLATE_MAIN, "presentationml.presentation.main+xml")
    );
  }
  return pkg.toBuffer();
}

/** Merge 1-based numbers into ranges (`1–3, 7`). */
function rangesOf(numbers: readonly number[]): string {
  const ranges: Array<[number, number]> = [];
  for (const n of numbers) {
    const last = ranges.at(-1);
    if (last && last[1] === n - 1) last[1] = n;
    else ranges.push([n, n]);
  }
  return ranges.map(([from, to]) => (from === to ? `${from}` : `${from}–${to}`)).join(", ");
}

/**
 * Render the given slides of a package in batches; returns the pictures that
 * came out and, for the batches that did not, one warning per distinct reason.
 */
export async function renderSlidePictures(
  original: Uint8Array,
  slideParts: readonly string[],
  render?: RenderDeckPages,
  batchSize: number = SLIDE_PICTURE_BATCH,
  /** Told after each batch, rendered or failed, with the share of batches done. */
  progress?: (fraction: number) => void
): Promise<SlidePictures> {
  const pictures = new Map<number, Uint8Array>();
  const failed = new Map<string, number[]>();
  for (let from = 0; from < slideParts.length; from += batchSize) {
    const batch = slideParts.slice(from, from + batchSize);
    const numbers = batch.map((_, offset) => from + offset + 1);
    try {
      const deck = await slideSubsetDeck(original, batch);
      const pages = await renderPackagePages(
        deck,
        batch.length,
        render,
        REFERENCE_PICTURE_LONG_EDGE
      );
      for (const [offset] of batch.entries()) {
        const png = pages.get(offset + 1);
        if (png) pictures.set(from + offset, await slideJpeg(png));
      }
    } catch (error) {
      noteSuppressedError(
        "design-system-office-slide-pictures.render-slides",
        error,
        "best-effort"
      );
      const reason = unknownErrorMessage(error);
      failed.set(reason, [...(failed.get(reason) ?? []), ...numbers]);
    }
    progress?.(Math.min(from + batchSize, slideParts.length) / slideParts.length);
  }
  const warnings = [...failed].map(([reason, numbers]) =>
    designWarning("component_pictures_failed", { range: rangesOf(numbers), detail: reason })
  );
  const missing = slideParts.length - pictures.size;
  if (missing > 0 && warnings.length === 0) {
    warnings.push(
      designWarning("component_pictures_partial", { count: missing, total: slideParts.length })
    );
  }
  return { pictures, warnings };
}

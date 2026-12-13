/**
 * A web font file made into the Embedded OpenType a PowerPoint deck embeds
 * (`artifact-export-pptx-fonts.ts`): woff / woff2 decoded to sfnt, a variable
 * font pinned to the one weight its slot shows (PowerPoint reads a font's
 * default instance, and a family's default is often its thinnest weight),
 * every glyph kept so the text stays editable, then named, weighted and
 * wrapped as one regular / bold / italic / bold italic face of the family the
 * slide's text runs name. A font PowerPoint cannot or may not embed is
 * refused with why.
 */

import { noteSuppressedError } from "../utils/unknown-error.js";
import { buildEot } from "./font-eot.js";
import {
  cmapCovers,
  detectFontFormat,
  hasTrueTypeOutlines,
  parseSfnt,
  readAxes,
  readEmbeddingBits,
  restyleFace,
  writeSfnt,
  type SfntTables
} from "./font-sfnt.js";

/** `license`: the font forbids embedding; `format`: not TrueType outlines (CFF, collection, unreadable); `convert`: decoding or instancing failed. */
export type FontRefusal = "license" | "format" | "convert";

/** An embeddable font: its EOT, and whether the font has a glyph for a code point. */
export interface PreparedFont {
  eot: Buffer;
  covers: (codePoint: number) => boolean;
}

export interface FontFaceRequest {
  /** The font file as the page loaded it (woff2, woff, ttf, otf). */
  bytes: Buffer;
  /** The typeface name the slide's text runs use. */
  family: string;
  bold: boolean;
  italic: boolean;
  /** The CSS weight the slot shows (picks the instance of a variable font). */
  weight: number;
}

// @provenance external
const FS_TYPE_RESTRICTED = 0x0002;
// @provenance external
const FS_TYPE_PREVIEW_PRINT = 0x0004;
// @provenance external
const FS_TYPE_EDITABLE = 0x0008;
// @provenance external
const FS_TYPE_BITMAP_ONLY = 0x0200;

/** OS/2 `fsType`: restricted-licence fonts and bitmap-only embedding keep the outlines out of a document. */
export function embeddingForbidden(fsType: number): boolean {
  if (fsType & FS_TYPE_BITMAP_ONLY) return true;
  return (
    (fsType & FS_TYPE_RESTRICTED) !== 0 &&
    (fsType & (FS_TYPE_PREVIEW_PRINT | FS_TYPE_EDITABLE)) === 0
  );
}

/** OS/2 `fsType` of a font that may be installed from a document: none of the restricted, preview-and-print, editable or bitmap-only bits. */
export const embeddingInstallable = (fsType: number): boolean =>
  (fsType &
    (FS_TYPE_RESTRICTED | FS_TYPE_PREVIEW_PRINT | FS_TYPE_EDITABLE | FS_TYPE_BITMAP_ONLY)) ===
  0;

type SubsetFont = (
  font: Uint8Array,
  text: string,
  options?: {
    targetFormat?: "sfnt";
    keepAllGlyphs?: boolean;
    variationAxes?: Record<string, number>;
  }
) => Promise<Buffer>;

/** subset-font is CJS: its function sits on the namespace or on `default`. */
async function loadSubsetFont(): Promise<SubsetFont> {
  const mod = (await import("subset-font")) as Record<string, unknown>;
  for (const candidate of [mod, mod.default, (mod.default as Record<string, unknown>)?.default]) {
    if (typeof candidate === "function") return candidate as SubsetFont;
  }
  throw new Error("subset-font did not load");
}

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, value));

export async function prepareEmbeddedFont(
  request: FontFaceRequest
): Promise<PreparedFont | { refused: FontRefusal }> {
  const format = detectFontFormat(request.bytes);
  if (format === null || format === "collection") return { refused: "format" };
  let file = request.bytes;
  try {
    const subsetFont = await loadSubsetFont();
    if (format !== "sfnt") {
      file = await subsetFont(file, "", { targetFormat: "sfnt", keepAllGlyphs: true });
    }
    let parsed = parseSfnt(file);
    if (!parsed) return { refused: "format" };
    const fsType = readEmbeddingBits(parsed.tables);
    if (fsType === null) return { refused: "format" };
    if (embeddingForbidden(fsType)) return { refused: "license" };
    if (!hasTrueTypeOutlines(parsed.tables)) return { refused: "format" };
    const axes = readAxes(parsed.tables);
    if (axes.length > 0) {
      const pins = Object.fromEntries(
        axes.map((axis) => [
          axis.tag,
          axis.tag === "wght" ? clamp(request.weight, axis.min, axis.max) : axis.def
        ])
      );
      file = await subsetFont(file, "", {
        targetFormat: "sfnt",
        keepAllGlyphs: true,
        variationAxes: pins
      });
      parsed = parseSfnt(file);
      if (!parsed || parsed.tables.has("fvar")) return { refused: "convert" };
    }
    const styled: SfntTables = restyleFace(parsed.tables, request);
    const out = writeSfnt(styled, parsed.version);
    const reparsed = parseSfnt(out);
    const eot = reparsed ? buildEot(out, reparsed.tables) : null;
    const covers = reparsed ? cmapCovers(reparsed.tables) : null;
    return eot && covers ? { eot, covers } : { refused: "format" };
  } catch (error) {
    noteSuppressedError("font-embed-prepare", error, "best-effort");
    return { refused: "convert" };
  }
}

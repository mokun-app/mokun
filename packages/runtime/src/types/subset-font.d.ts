/**
 * Ambient types for `subset-font` (BSD-3-Clause, ships no types). Only the
 * surface the font embedding uses (`tools/font-embed-prepare.ts`): decode a
 * web font to sfnt and pin variation axes, keeping every glyph.
 *
 * Shapes verified against subset-font@2.9.0.
 */

declare module "subset-font" {
  export interface SubsetFontOptions {
    targetFormat?: "sfnt" | "woff" | "woff2";
    keepAllGlyphs?: boolean;
    /** Pin an axis to one value (`{ wght: 700 }`). */
    variationAxes?: Record<string, number>;
  }

  export default function subsetFont(
    font: Uint8Array,
    text: string,
    options?: SubsetFontOptions
  ): Promise<Buffer>;
}

/**
 * The PNG a screenshot becomes inside an editable deck. A capture at twice the
 * resolution is four times the pixels; what repeats in flat art compresses
 * well, so the bytes are re-encoded losslessly: at maximum deflate, and as an indexed image when the picture uses 256
 * colours (alpha included) or fewer, which is exact, never a quantisation.
 */

/**
 * Colour count up to which a PNG is written indexed: the 8-bit palette of the format.
 * @provenance external
 */
const PALETTE_COLORS = 256;

/** Whether the RGBA pixels use at most PALETTE_COLORS distinct values (stops reading at the first one over). */
function fitsPalette(rgba: Uint8Array): boolean {
  const pixels = new Uint32Array(rgba.buffer, 0, rgba.length >> 2);
  const seen = new Set<number>();
  let previous = -1;
  for (const pixel of pixels) {
    if (pixel === previous) continue;
    previous = pixel;
    seen.add(pixel);
    if (seen.size > PALETTE_COLORS) return false;
  }
  return true;
}

/** The same picture in fewer bytes (the input when re-encoding does not shrink it). */
export async function compactPng(png: Buffer): Promise<Buffer> {
  const { default: sharp } = await import("sharp");
  const raw = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const aligned = Uint8Array.from(raw.data);
  const out = await sharp(aligned, {
    raw: { width: raw.info.width, height: raw.info.height, channels: 4 }
  })
    .png({
      compressionLevel: 9,
      ...(fitsPalette(aligned) ? { palette: true, quality: 100 } : {})
    })
    .toBuffer();
  return out.length < png.length ? out : png;
}

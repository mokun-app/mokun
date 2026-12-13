/** Burns redaction boxes into a rendered page bitmap, so the pixels under them no longer exist. */

export interface PdfBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Margin in points added around a redaction box so antialiased edges are covered.
 * @provenance design
 */
const BOX_MARGIN_PT = 1.5;

/**
 * `png` is a render of a page `pageWidth` × `pageHeight` points; `boxes` are in
 * PDF user space (origin bottom-left). The scale comes from the bitmap itself,
 * not from the dpi that was asked for, so a rasterizer that sized the page
 * differently still lands the boxes on the right pixels.
 */
export async function burnRedactionBoxes(
  png: Uint8Array,
  boxes: readonly PdfBox[],
  pageWidth: number,
  pageHeight: number
): Promise<Buffer> {
  const { default: sharp } = await import("sharp");
  const { data, info } = await sharp(png)
    .removeAlpha()
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height, channels } = info;
  const scaleX = width / pageWidth;
  const scaleY = height / pageHeight;
  for (const box of boxes) {
    const left = Math.max(0, Math.floor((box.x - BOX_MARGIN_PT) * scaleX));
    const right = Math.min(width, Math.ceil((box.x + box.w + BOX_MARGIN_PT) * scaleX));
    const top = Math.max(0, Math.floor((pageHeight - box.y - box.h - BOX_MARGIN_PT) * scaleY));
    const bottom = Math.min(height, Math.ceil((pageHeight - box.y + BOX_MARGIN_PT) * scaleY));
    for (let row = top; row < bottom; row++) {
      data.fill(0, (row * width + left) * channels, (row * width + right) * channels);
    }
  }
  return sharp(data, { raw: { width, height, channels } }).png().toBuffer();
}

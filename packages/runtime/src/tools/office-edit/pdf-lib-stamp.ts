/** Visual stamps of the portable PDF engine: signature, watermark, page numbers. */

import {
  embedImage,
  pageNumbers,
  undrawableChars,
  undrawableReason,
  type PdfOpRun
} from "./pdf-lib-common.js";

/** A visual signature (image and/or text) on one page — not a digital signature. */
export async function opSign({
  lib,
  doc,
  op,
  count,

  fail,
  changes
}: PdfOpRun): Promise<void> {
  const { StandardFonts, rgb } = lib;
  const imagePath = typeof op.imagePath === "string" ? op.imagePath : "";
  const image = imagePath ? await embedImage(doc, imagePath) : null;
  if (imagePath && !image) {
    fail("the image could not be read (PNG or JPEG)");
    return;
  }
  const text = typeof op.text === "string" ? op.text : "";
  const number = pageNumbers(op.page ?? count, count)[0];
  if (!number) {
    fail("no valid page to sign");
    return;
  }
  if (!image && !text) {
    fail("sign needs a signature image or text");
    return;
  }
  const page = doc.getPage(number - 1);
  const { width, height } = page.getSize();
  const position = typeof op.position === "string" ? op.position : "bottom-right";
  const w = width * 0.3;
  const h = image ? (image.height * w) / image.width : 0;
  const x = position.endsWith("left") ? 54 : width - 54 - w;
  const y = position.startsWith("top") ? height - 54 - h : 72;
  const regular = text ? await doc.embedFont(StandardFonts.Helvetica) : null;
  const missing = regular ? undrawableChars(regular, text) : [];
  if (missing.length) {
    fail(undrawableReason(missing));
    return;
  }
  if (image) page.drawImage(image, { x, y, width: w, height: h });
  if (regular)
    page.drawText(text, {
      x,
      y: y - 14,
      size: 9,
      font: regular,
      color: rgb(0.25, 0.25, 0.25)
    });
  changes.push(
    `visual signature on page ${number} (an image/text stamp — not a digital signature)`
  );
  return;
}

/** A text or image watermark drawn into the pages. */
export async function opWatermark({
  lib,
  doc,
  op,
  count,

  fail,
  changes
}: PdfOpRun): Promise<void> {
  const { StandardFonts, degrees, rgb } = lib;
  const font = () => doc.embedFont(StandardFonts.HelveticaBold);
  const imagePath = typeof op.imagePath === "string" ? op.imagePath : "";
  const image = imagePath ? await embedImage(doc, imagePath) : null;
  if (imagePath && !image) {
    fail("the image could not be read (PNG or JPEG)");
    return;
  }
  if (image) {
    const opacity = Number(op.opacity ?? 0.25);
    const pages = pageNumbers(op.pages ?? `1-${count}`, count);
    for (const p of pages) {
      const page = doc.getPage(p - 1);
      const { width, height } = page.getSize();
      const scale = Math.min((width * 0.6) / image.width, (height * 0.6) / image.height);
      page.drawImage(image, {
        x: (width - image.width * scale) / 2,
        y: (height - image.height * scale) / 2,
        width: image.width * scale,
        height: image.height * scale,
        opacity
      });
    }
    changes.push(`image watermark on ${pages.length} page(s) (drawn into the page)`);
    return;
  }
  const text = typeof op.text === "string" ? op.text : "";
  if (!text) {
    fail("watermark needs text or image");
    return;
  }
  const opacity = Number(op.opacity ?? 0.25);
  const bold = await font();
  const missing = undrawableChars(bold, text);
  if (missing.length) {
    fail(undrawableReason(missing));
    return;
  }
  const pages = pageNumbers(op.pages ?? `1-${count}`, count);
  for (const p of pages) {
    const page = doc.getPage(p - 1);
    const { width, height } = page.getSize();
    const size = Math.max(18, (Math.min(width, height) / Math.max(6, text.length)) * 1.6);
    const textWidth = bold.widthOfTextAtSize(text, size);
    page.drawText(text, {
      x: (width - textWidth * 0.8) / 2,
      y: height / 2 - size,
      size,
      font: bold,
      color: rgb(0.25, 0.25, 0.25),
      opacity,
      rotate: degrees(30)
    });
  }
  changes.push(`watermark "${text}" on ${pages.length} page(s) (drawn into the page)`);
  return;
}

/** A page-number label centred at the foot of every page. */
export async function opStampPageNumbers({
  lib,
  doc,
  op,
  count,

  fail,
  changes
}: PdfOpRun): Promise<void> {
  const { StandardFonts, rgb } = lib;
  const font = () => doc.embedFont(StandardFonts.HelveticaBold);
  const format = typeof op.format === "string" && op.format ? op.format : "{n} / {total}";
  const bold = await font();
  const missing = undrawableChars(bold, format.replace(/\{n\}|\{total\}/g, ""));
  if (missing.length) {
    fail(undrawableReason(missing));
    return;
  }
  for (let p = 1; p <= count; p++) {
    const page = doc.getPage(p - 1);
    const label = format.replace("{n}", String(p)).replace("{total}", String(count));
    const width = bold.widthOfTextAtSize(label, 9);
    page.drawText(label, {
      x: (page.getWidth() - width) / 2,
      y: 18,
      size: 9,
      font: bold,
      color: rgb(0.25, 0.25, 0.25)
    });
  }
  changes.push(`page numbers stamped on ${count} page(s)`);
  return;
}

import type { SlideSpec } from "./presentation-generator-types.js";
import { mixHex } from "./presentation-theme.js";
import {
  W,
  H,
  MARGIN,
  addEyebrow,
  fitFontSize,
  textBase,
  textHeight,
  type PptxSlide,
  type SlideRenderContext
} from "./presentation-slide-primitives.js";
import { renderBulletList } from "./presentation-slide-lists.js";
import { unknownErrorMessage } from "../../utils/unknown-error.js";

const IMAGE_W = 6.15;

/** Full-bleed half: the image (cover-cropped) or a quiet tonal placeholder. */
function renderImagePane(slide: PptxSlide, s: SlideSpec, ctx: SlideRenderContext, x: number): void {
  const { theme } = ctx;
  slide.addShape("rect", {
    x,
    y: 0,
    w: IMAGE_W,
    h: H,
    fill: { color: theme.accentWash },
    line: { type: "none" }
  });
  if (s.imageUrl) {
    try {
      const isEmbedded = /^image\/[a-zA-Z0-9.+-]+;base64,/i.test(s.imageUrl);
      slide.addImage({
        ...(isEmbedded ? { data: s.imageUrl } : { path: s.imageUrl }),
        x,
        y: 0,
        w: IMAGE_W,
        h: H,
        sizing: { type: "cover", w: IMAGE_W, h: H }
      });
      return;
    } catch (error) {
      // Fall through to the tonal placeholder.
      console.warn(`[presentation] image could not be placed: ${unknownErrorMessage(error)}`);
    }
  }
  const d = 3.4;
  slide.addShape("ellipse", {
    x: x + (IMAGE_W - d) / 2,
    y: (H - d) / 2,
    w: d,
    h: d,
    fill: { color: mixHex(theme.accentWash, ctx.accent, 0.22) },
    line: { type: "none" }
  });
}

/** The title beside the image; returns where the content below it starts. */
function addSideTitle(
  slide: PptxSlide,
  ctx: SlideRenderContext,
  title: string | undefined,
  box: { x: number; y: number; w: number }
): number {
  const { theme } = ctx;
  const { x, y, w } = box;
  if (!title) return y;
  const pt = fitFontSize(title, { w, h: 1.9 }, theme.style === "editorial" ? 38 : 34, 22, 1.08);
  const h = textHeight(title, pt, w, 1.08);
  slide.addText(title, {
    ...textBase(ctx, true),
    x,
    y,
    w,
    h: h + 0.1,
    fontSize: pt,
    bold: theme.headingBold,
    color: theme.textColor,
    lineSpacingMultiple: 0.95,
    charSpacing: theme.headingBold ? -0.4 : -0.2
  });
  return y + h + 0.25;
}

function renderImageSide(
  slide: PptxSlide,
  s: SlideSpec,
  ctx: SlideRenderContext,
  imageSide: "left" | "right"
): void {
  const { theme } = ctx;
  const imgX = imageSide === "right" ? W - IMAGE_W : 0;
  renderImagePane(slide, s, ctx, imgX);

  const gutter = 0.7;
  const textX = imageSide === "right" ? MARGIN : IMAGE_W + gutter;
  const textW = W - IMAGE_W - gutter - MARGIN;
  addEyebrow(slide, ctx, ctx.label, textX, 0.38, textW);

  let y = addSideTitle(slide, ctx, s.title, { x: textX, y: 1.3, w: textW });
  slide.addShape("rect", {
    x: textX,
    y,
    w: 0.5,
    h: 0.06,
    fill: { color: ctx.accent },
    line: { type: "none" }
  });
  y += 0.4;
  if (s.subtitle) {
    slide.addText(s.subtitle, {
      ...textBase(ctx),
      x: textX,
      y,
      w: textW,
      h: 0.5,
      fontSize: 15,
      color: theme.mutedColor
    });
    y += 0.55;
  }
  const bottom = H - (s.imageCaption ? 1.15 : 0.8);
  if (s.body) {
    const maxH = s.bullets?.length ? 1.4 : bottom - y;
    const pt = fitFontSize(s.body, { w: textW, h: maxH }, 19, 12, 1.35);
    const h = Math.min(maxH, textHeight(s.body, pt, textW, 1.35));
    slide.addText(s.body, {
      ...textBase(ctx),
      x: textX,
      y,
      w: textW,
      h: h + 0.1,
      fontSize: pt,
      color: theme.textColor,
      lineSpacingMultiple: 1.2
    });
    y += h + 0.3;
  }
  if (s.bullets?.length) {
    // The text column is too narrow for a card grid — always a list here.
    renderBulletList(slide, ctx, s.bullets, textX, y, textW, bottom - y);
  }
  if (s.imageCaption) {
    slide.addText(s.imageCaption, {
      ...textBase(ctx),
      x: textX,
      y: H - 0.95,
      w: textW,
      h: 0.3,
      fontSize: 10,
      italic: true,
      color: theme.mutedColor,
      valign: "middle"
    });
  }
}

export { renderImageSide };

import type { ColumnContent, SlideSpec } from "./presentation-generator-types.js";
import {
  H,
  MARGIN,
  CONTENT_W,
  addHeading,
  addRunningHeader,
  addSurface,
  fitFontSize,
  textBase,
  textHeight,
  type PptxSlide,
  type SlideRenderContext
} from "./presentation-slide-primitives.js";
import { bulletsAsCards, renderBulletList, renderCardGrid } from "./presentation-slide-lists.js";

const CONTENT_BOTTOM = H - 0.75; // @provenance derived

/** Lead paragraph: large, readable measure (≈ 70 characters per line). */
function renderLead(
  slide: PptxSlide,
  ctx: SlideRenderContext,
  body: string,
  y: number,
  maxH: number,
  w = Math.min(CONTENT_W, 10.2)
): number {
  const pt = fitFontSize(body, { w, h: maxH }, 24, 14, 1.35);
  const h = Math.min(maxH, textHeight(body, pt, w, 1.35));
  slide.addText(body, {
    ...textBase(ctx),
    x: MARGIN,
    y,
    w,
    h: h + 0.1,
    fontSize: pt,
    color: ctx.theme.textColor,
    lineSpacingMultiple: 1.22,
    paraSpaceAfter: 8
  });
  return y + h + 0.3;
}

/**
 * Body + bullets block shared by "bullets" and "title-content": an optional
 * lead paragraph, then either a card grid (short parallel points) or a list.
 */
function renderBodyAndBullets(
  slide: PptxSlide,
  s: SlideSpec,
  ctx: SlideRenderContext,
  top: number
): void {
  let y = top;
  if (s.body) {
    const maxH = s.bullets?.length ? 1.3 : CONTENT_BOTTOM - y;
    y = renderLead(slide, ctx, s.body, y, maxH);
  }
  if (!s.bullets?.length) return;
  const h = CONTENT_BOTTOM - y;
  const cards = bulletsAsCards(s.bullets);
  if (cards && h >= 1.8) {
    renderCardGrid(slide, ctx, cards, MARGIN, y, CONTENT_W, h);
    return;
  }
  renderBulletList(slide, ctx, s.bullets, MARGIN, y, Math.min(CONTENT_W, 10.8), h);
}

function renderTitleContent(slide: PptxSlide, s: SlideSpec, ctx: SlideRenderContext): void {
  addRunningHeader(slide, ctx);
  const top = addHeading(slide, ctx, s.title, s.subtitle);
  renderBodyAndBullets(slide, s, ctx, top);
}

function renderBullets(slide: PptxSlide, s: SlideSpec, ctx: SlideRenderContext): void {
  renderTitleContent(slide, s, ctx);
}

function renderColumn(
  slide: PptxSlide,
  ctx: SlideRenderContext,
  col: ColumnContent,
  index: number,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const { theme } = ctx;
  const pad = addSurface(slide, ctx, x, y, w, h);
  const innerX = x + pad;
  const innerW = w - pad * 2;
  let cy = y + (pad || 0.28);
  slide.addShape("rect", {
    x: innerX,
    y: cy,
    w: 0.36,
    h: 0.06,
    fill: { color: index === 0 ? ctx.accent : theme.accentSecondary },
    line: { type: "none" }
  });
  cy += 0.26;
  if (col.heading) {
    const pt = fitFontSize(col.heading, { w: innerW, h: 0.9 }, 22, 15, 1.15);
    const hh = textHeight(col.heading, pt, innerW, 1.15);
    slide.addText(col.heading, {
      ...textBase(ctx, true),
      x: innerX,
      y: cy,
      w: innerW,
      h: hh + 0.06,
      fontSize: pt,
      bold: theme.headingBold,
      color: theme.textColor
    });
    cy += hh + 0.22;
  }
  const remaining = y + h - cy - (pad || 0.1);
  if (col.body) {
    const pt = fitFontSize(
      col.body,
      { w: innerW, h: col.bullets?.length ? remaining / 2 : remaining },
      17,
      12,
      1.35
    );
    const bh = textHeight(col.body, pt, innerW, 1.35);
    slide.addText(col.body, {
      ...textBase(ctx),
      x: innerX,
      y: cy,
      w: innerW,
      h: bh + 0.1,
      fontSize: pt,
      color: theme.mutedColor,
      lineSpacingMultiple: 1.18
    });
    cy += bh + 0.2;
  }
  if (col.bullets?.length) {
    renderBulletList(slide, ctx, col.bullets, innerX, cy, innerW, y + h - cy - (pad || 0.1));
  }
}

function renderTwoColumn(slide: PptxSlide, s: SlideSpec, ctx: SlideRenderContext): void {
  addRunningHeader(slide, ctx);
  const top = addHeading(slide, ctx, s.title, s.subtitle);
  const gap = ctx.theme.style === "editorial" ? 0.6 : 0.3;
  const colW = (CONTENT_W - gap) / 2;
  const h = CONTENT_BOTTOM - top;
  const cols = [s.columnLeft, s.columnRight];
  cols.forEach((col, i) => {
    if (col) renderColumn(slide, ctx, col, i, MARGIN + i * (colW + gap), top, colW, h);
  });
}

export { renderTitleContent, renderTwoColumn, renderBullets, CONTENT_BOTTOM };

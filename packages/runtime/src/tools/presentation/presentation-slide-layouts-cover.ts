/**
 * Hero layouts — cover, section divider, pull quote. Structure is shared; the
 * theme style picks the ornament (studio: Bauhaus orbs on an accent field,
 * midnight: the aurora master backdrop, editorial: masthead rules + serif).
 */

import type { SlideSpec } from "./presentation-generator-types.js";
import { mixHex } from "./presentation-theme.js";
import {
  W,
  H,
  MARGIN,
  CONTENT_W,
  addEyebrow,
  fitFontSize,
  textBase,
  textHeight,
  type PptxSlide,
  type SlideRenderContext
} from "./presentation-slide-primitives.js";

function circle(slide: PptxSlide, x: number, y: number, d: number, color: string): void {
  slide.addShape("ellipse", { x, y, w: d, h: d, fill: { color }, line: { type: "none" } });
}

function rule(
  slide: PptxSlide,
  x: number,
  y: number,
  w: number,
  color: string,
  width = 0.75
): void {
  slide.addShape("line", { x, y, w, h: 0, line: { color, width } });
}

/** The cover's ornament and kicker: orbs, masthead row or marker, by theme style. */
function addCoverMasthead(slide: PptxSlide, ctx: SlideRenderContext, kicker: string): void {
  const { theme, accent } = ctx;
  const style = theme.style;
  if (style === "studio") {
    circle(slide, W - 4.75, -1.35, 6.6, accent);
    circle(slide, W - 4.35, 4.7, 1.6, theme.accentSecondary);
    circle(slide, W - 1.85, 4.95, 0.42, theme.textColor);
  }

  if (style === "editorial") {
    if (kicker) addEyebrow(slide, ctx, kicker, MARGIN, 0.5, CONTENT_W / 2, theme.textColor);
    if (ctx.author && ctx.author !== kicker) {
      slide.addText(ctx.author, {
        ...textBase(ctx),
        x: W / 2,
        y: 0.5,
        w: W / 2 - MARGIN,
        h: 0.26,
        fontSize: 10,
        color: theme.mutedColor,
        align: "right",
        valign: "middle"
      });
    }
    rule(slide, MARGIN, 0.9, CONTENT_W, theme.textColor, 1.5);
  } else if (kicker) {
    if (style === "studio") {
      slide.addShape("rect", {
        x: MARGIN,
        y: 0.685,
        w: 0.11,
        h: 0.11,
        fill: { color: accent },
        line: { type: "none" }
      });
    }
    addEyebrow(
      slide,
      ctx,
      kicker,
      MARGIN + (style === "studio" ? 0.24 : 0),
      0.6,
      6,
      style === "midnight" ? accent : theme.mutedColor
    );
  }
}

/** The rule above the foot of the cover, with the byline under it. */
function addCoverByline(
  slide: PptxSlide,
  ctx: SlideRenderContext,
  byline: string | undefined,
  textW: number
): void {
  const { theme } = ctx;
  const style = theme.style;
  rule(slide, MARGIN, H - 1.0, style === "studio" ? textW : CONTENT_W, theme.hairline);
  if (byline) {
    slide.addText(byline, {
      ...textBase(ctx),
      x: MARGIN,
      y: H - 0.82,
      w: textW,
      h: 0.3,
      fontSize: 11,
      color: theme.mutedColor,
      valign: "middle"
    });
  }
}

function renderTitleSlide(slide: PptxSlide, s: SlideSpec, ctx: SlideRenderContext): void {
  const { theme, accent } = ctx;
  const style = theme.style;
  const kicker = ctx.company ?? ctx.author ?? "";
  // Studio leaves the right third to the orb composition.
  const textW = style === "studio" ? 7.9 : style === "midnight" ? 10.6 : CONTENT_W - 0.8;

  addCoverMasthead(slide, ctx, kicker);

  // Title block: studio sits it beside the orbs; the full-width covers anchor
  // it to the lower half, like a poster or magazine cover.
  const titlePt = s.title
    ? fitFontSize(s.title, { w: textW, h: 2.6 }, style === "editorial" ? 66 : 62, 36, 1.0)
    : 0;
  const titleH = s.title ? textHeight(s.title, titlePt, textW, 1.0) : 0;
  const subW = textW - 0.6;
  const subPt = s.subtitle ? fitFontSize(s.subtitle, { w: subW, h: 1.1 }, 21, 15, 1.3) : 0;
  const subH = s.subtitle ? textHeight(s.subtitle, subPt, subW, 1.3) : 0;
  const blockH = titleH + (s.subtitle ? 0.3 + subH : 0);
  let y = style === "studio" ? 2.35 : Math.max(2.15, H - 1.6 - blockH);
  if (style === "editorial") {
    slide.addShape("rect", {
      x: MARGIN,
      y: y - 0.45,
      w: 1.1,
      h: 0.09,
      fill: { color: accent },
      line: { type: "none" }
    });
  }
  if (s.title) {
    slide.addText(s.title, {
      ...textBase(ctx, true),
      x: MARGIN,
      y,
      w: textW,
      h: titleH + 0.15,
      fontSize: titlePt,
      bold: theme.headingBold,
      color: theme.textColor,
      lineSpacingMultiple: 0.92,
      charSpacing: theme.headingBold ? -1 : -0.5
    });
    y += titleH + 0.3;
  }
  if (s.subtitle) {
    slide.addText(s.subtitle, {
      ...textBase(ctx, style === "editorial"),
      x: MARGIN,
      y,
      w: subW,
      h: subH + 0.1,
      fontSize: subPt,
      italic: style === "editorial",
      color: theme.mutedColor,
      lineSpacingMultiple: 1.15
    });
  }

  addCoverByline(slide, ctx, s.body?.trim(), textW);
}

/** The ground of a section slide and the colours text takes on it. */
function paintSectionGround(
  slide: PptxSlide,
  ctx: SlideRenderContext
): { ink: string; soft: string; numberColor: string } {
  const { theme, accent } = ctx;
  if (theme.style !== "studio") {
    return { ink: theme.textColor, soft: theme.mutedColor, numberColor: accent };
  }
  // Full accent field with tonal orbs — the deck's rhythm break.
  slide.addShape("rect", {
    x: 0,
    y: 0,
    w: W,
    h: H,
    fill: { color: accent },
    line: { type: "none" }
  });
  circle(slide, W - 5.2, 1.6, 7.4, mixHex(accent, theme.onAccent, 0.1));
  circle(slide, W - 3.0, 3.8, 2.2, mixHex(accent, theme.onAccent, 0.2));
  return {
    ink: theme.onAccent,
    soft: mixHex(accent, theme.onAccent, 0.78),
    numberColor: theme.onAccent
  };
}

function renderSection(slide: PptxSlide, s: SlideSpec, ctx: SlideRenderContext): void {
  const { theme } = ctx;
  const style = theme.style;
  const { ink, soft, numberColor } = paintSectionGround(slide, ctx);

  const number = s.sectionNumber !== undefined ? String(s.sectionNumber) : "";
  if (number) {
    slide.addText(number, {
      ...textBase(ctx, true),
      x: MARGIN - 0.06,
      y: style === "editorial" ? 0.55 : 0.5,
      w: 7,
      h: 2.6,
      fontSize: style === "editorial" ? 170 : 150,
      bold: theme.headingBold,
      italic: style === "editorial",
      color: numberColor,
      charSpacing: -4,
      lineSpacingMultiple: 0.85
    });
  }

  const textW = style === "studio" ? 7.6 : 9.5;
  const titlePt = s.title ? fitFontSize(s.title, { w: textW, h: 1.9 }, 50, 32, 1.0) : 0;
  const titleH = s.title ? textHeight(s.title, titlePt, textW, 1.0) : 0;
  const subH = s.subtitle ? textHeight(s.subtitle, 18, textW, 1.3) : 0;
  const bottom = H - 0.95;
  const titleY = bottom - subH - (s.subtitle ? 0.2 : 0) - titleH;
  rule(
    slide,
    MARGIN,
    titleY - 0.38,
    style === "editorial" ? CONTENT_W : 1.2,
    style === "editorial" ? theme.rule : ink,
    style === "editorial" ? 0.75 : 2
  );
  if (s.title) {
    slide.addText(s.title, {
      ...textBase(ctx, true),
      x: MARGIN,
      y: titleY,
      w: textW,
      h: titleH + 0.12,
      fontSize: titlePt,
      bold: theme.headingBold,
      color: ink,
      lineSpacingMultiple: 0.95,
      charSpacing: theme.headingBold ? -0.8 : -0.3
    });
  }
  if (s.subtitle) {
    slide.addText(s.subtitle, {
      ...textBase(ctx),
      x: MARGIN,
      y: titleY + titleH + 0.2,
      w: textW,
      h: subH + 0.05,
      fontSize: 18,
      color: soft,
      lineSpacingMultiple: 1.15
    });
  }
}

function renderQuote(slide: PptxSlide, s: SlideSpec, ctx: SlideRenderContext): void {
  const { theme, accent } = ctx;
  const editorial = theme.style === "editorial";
  const quoteW = 10.6;
  const pt = s.quote ? fitFontSize(s.quote, { w: quoteW, h: 3.3 }, 40, 22, 1.2) : 0;
  const h = s.quote ? textHeight(s.quote, pt, quoteW, 1.2) : 0;
  const quoteY = Math.max(2.05, 4.0 - h / 2);
  // The glyph hangs just above the first line, not in a corner of its own.
  slide.addText("\u201C", {
    ...textBase(ctx, true),
    fontFace: editorial ? theme.headingFont : "Georgia",
    x: MARGIN - 0.06,
    y: quoteY - 1.45,
    w: 1.6,
    h: 1.6,
    fontSize: 120,
    color: accent
  });
  if (s.quote) {
    slide.addText(s.quote, {
      ...textBase(ctx, true),
      x: MARGIN,
      y: quoteY,
      w: quoteW,
      h: h + 0.2,
      fontSize: pt,
      italic: editorial,
      bold: false,
      color: theme.textColor,
      lineSpacingMultiple: 1.08,
      charSpacing: editorial ? 0 : -0.4
    });
  }
  if (s.quoteAttribution) {
    slide.addShape("rect", {
      x: MARGIN,
      y: H - 1.22,
      w: 0.5,
      h: 0.05,
      fill: { color: accent },
      line: { type: "none" }
    });
    slide.addText(s.quoteAttribution, {
      ...textBase(ctx),
      x: MARGIN + 0.7,
      y: H - 1.38,
      w: 9,
      h: 0.36,
      fontSize: 14,
      color: theme.mutedColor,
      valign: "middle"
    });
  }
}

export { renderTitleSlide, renderQuote, renderSection };

/**
 * Shared slide kit: grid constants, the render context, text fitting, the
 * running header, headings and surfaces (card / glass / hairline rule).
 * Layouts compose these; the theme tokens decide how each one looks.
 */

import type { HexColor } from "./presentation-generator-types.js";
import type { ResolvedPresentationTheme } from "./presentation-theme.js";
import { glyphWidthUnits } from "../../utils/text-segmentation.js";

const W = 13.333; // @provenance external PowerPoint widescreen (16:9) slide width in inches
const H = 7.5; // @provenance external PowerPoint widescreen (16:9) slide height in inches
/** Outer margin of the 12-column grid. */
const MARGIN = 0.75; // @provenance design
const CONTENT_W = W - MARGIN * 2; // @provenance derived

export interface SlideRenderContext {
  theme: ResolvedPresentationTheme;
  /** Accent for this slide (deck accent or the slide's accentOverride). */
  accent: HexColor;
  deckTitle: string;
  author?: string;
  company?: string;
  /** Running-header label: the slide's section, else the deck title. */
  label: string;
}

/** The pptxgenjs slide surface the layouts use. */
export interface PptxSlide {
  addShape(shape: string, options: Record<string, unknown>): void;
  addText(
    text: string | Array<{ text: string; options?: Record<string, unknown> }>,
    options: Record<string, unknown>
  ): void;
  addImage(options: Record<string, unknown>): void;
  addTable(rows: unknown[], options: Record<string, unknown>): void;
  addChart(type: string, data: unknown[], options: Record<string, unknown>): void;
}

/** A slide as the deck generator sees it: drawing surface plus deck-level fields. */
export interface PptxDeckSlide extends PptxSlide {
  background?: Record<string, unknown>;
  slideNumber?: Record<string, unknown>;
  addNotes(notes: string): void;
}

/** The pptxgenjs presentation members Mokun drives (the package is lazy-imported). */
export interface PptxDeck {
  author: string;
  company: string;
  title: string;
  subject: string;
  layout: string;
  defineLayout(layout: { name: string; width: number; height: number }): void;
  defineSlideMaster(master: Record<string, unknown>): void;
  addSlide(options: { masterName: string }): PptxDeckSlide;
  writeFile(options: { fileName: string }): Promise<unknown>;
}

/**
 * Estimated rendered lines of `text` at `pt` in a box `w` inches wide. Average
 * glyph advance ≈ 0.52em for Aptos/Georgia mixed-case text — deliberately a
 * little pessimistic so fitted text never spills.
 */
function estimateLines(text: string, pt: number, w: number, advance = 0.52): number {
  const perLine = Math.max(1, Math.floor((w * 72) / (pt * advance)));
  return text
    .split("\n")
    .reduce((sum, para) => sum + Math.max(1, Math.ceil(glyphWidthUnits(para) / perLine)), 0);
}

/** Largest size in [min, max] (step 2pt) whose estimated block fits `h`. */
function fitFontSize(
  text: string,
  box: { w: number; h: number },
  max: number,
  min: number,
  lineHeight = 1.15
): number {
  for (let pt = max; pt > min; pt -= 2) {
    if ((estimateLines(text, pt, box.w) * pt * lineHeight) / 72 <= box.h) return pt;
  }
  return min;
}

function textHeight(text: string, pt: number, w: number, lineHeight = 1.15): number {
  return (estimateLines(text, pt, w) * pt * lineHeight) / 72;
}

/** Common text options: no inset so text aligns to shapes and the grid. */
function textBase(ctx: SlideRenderContext, heading = false): Record<string, unknown> {
  return {
    fontFace: heading ? ctx.theme.headingFont : ctx.theme.bodyFont,
    margin: 0,
    valign: "top",
    align: "left"
  };
}

/** Small uppercase label, letter-spaced (eyebrows, column kickers, table heads). */
function addEyebrow(
  slide: PptxSlide,
  ctx: SlideRenderContext,
  text: string,
  x: number,
  y: number,
  w: number,
  color: HexColor = ctx.theme.mutedColor
): void {
  slide.addText(text.toUpperCase(), {
    ...textBase(ctx),
    x,
    y,
    w,
    h: 0.26,
    fontSize: 9.5,
    bold: true,
    color,
    charSpacing: 1.6,
    valign: "middle"
  });
}

/** Running header on content slides: marker + label (editorial: label row over a hairline). */
function addRunningHeader(slide: PptxSlide, ctx: SlideRenderContext): void {
  const { theme } = ctx;
  const y = 0.38;
  if (theme.style === "editorial") {
    addEyebrow(slide, ctx, ctx.label, MARGIN, y, CONTENT_W * 0.7);
    slide.addShape("line", {
      x: MARGIN,
      y: y + 0.36,
      w: CONTENT_W,
      h: 0,
      line: { color: theme.rule, width: 0.75 }
    });
    return;
  }
  slide.addShape(theme.style === "midnight" ? "ellipse" : "rect", {
    x: MARGIN,
    y: y + 0.085,
    w: 0.09,
    h: 0.09,
    fill: { color: ctx.accent },
    line: { type: "none" }
  });
  addEyebrow(slide, ctx, ctx.label, MARGIN + 0.2, y, CONTENT_W * 0.7);
}

/**
 * Heading block for content slides. Fits the title to at most two lines,
 * stacks the optional subtitle, and returns where content may start.
 */
function addHeading(
  slide: PptxSlide,
  ctx: SlideRenderContext,
  title: string | undefined,
  subtitle: string | undefined,
  options: { x?: number; y?: number; w?: number; max?: number } = {}
): number {
  const { theme } = ctx;
  const x = options.x ?? MARGIN;
  const w = options.w ?? CONTENT_W;
  let y = options.y ?? 0.92;
  if (title) {
    const max = options.max ?? (theme.style === "editorial" ? 38 : 34);
    const pt = fitFontSize(title, { w, h: (max * 1.08 * 2) / 72 }, max, 24, 1.08);
    const h = textHeight(title, pt, w, 1.08);
    slide.addText(title, {
      ...textBase(ctx, true),
      x,
      y,
      w,
      h: h + 0.08,
      fontSize: pt,
      bold: theme.headingBold,
      color: theme.textColor,
      lineSpacingMultiple: 0.95,
      charSpacing: theme.headingBold ? -0.4 : -0.2
    });
    y += h + 0.14;
  }
  if (subtitle) {
    const pt = 16;
    const h = textHeight(subtitle, pt, w, 1.25);
    slide.addText(subtitle, {
      ...textBase(ctx),
      x,
      y,
      w,
      h: h + 0.05,
      fontSize: pt,
      color: theme.mutedColor,
      lineSpacingMultiple: 1.1
    });
    y += h + 0.1;
  }
  return Math.max(y + 0.35, 2.0);
}

/**
 * A content container in the theme's surface style: a white card with a
 * hairline (studio), a glass panel (midnight), or only a top rule (editorial).
 * Returns the inner padding to use for content inside it.
 */
function addSurface(
  slide: PptxSlide,
  ctx: SlideRenderContext,
  x: number,
  y: number,
  w: number,
  h: number
): number {
  const { theme } = ctx;
  if (theme.style === "editorial") {
    slide.addShape("line", { x, y, w, h: 0, line: { color: theme.rule, width: 1 } });
    return 0;
  }
  slide.addShape("roundRect", {
    x,
    y,
    w,
    h,
    rectRadius: 0.14,
    fill: { color: theme.surface },
    line: { color: theme.hairline, width: 0.75 }
  });
  return 0.32;
}

/** Footnote bottom-left (all layouts), muted. */
function addFootnote(
  slide: PptxSlide,
  ctx: SlideRenderContext,
  text: string,
  color?: HexColor
): void {
  slide.addText(text, {
    ...textBase(ctx),
    x: MARGIN,
    y: H - 0.52,
    w: CONTENT_W - 1.2,
    h: 0.26,
    fontSize: 9,
    color: color ?? ctx.theme.mutedColor,
    valign: "middle"
  });
}

export {
  W,
  H,
  MARGIN,
  CONTENT_W,
  estimateLines,
  fitFontSize,
  textHeight,
  textBase,
  addEyebrow,
  addRunningHeader,
  addHeading,
  addSurface,
  addFootnote
};

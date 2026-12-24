/**
 * Shared slide kit: grid constants, the render context, text fitting, the
 * running header, headings, surfaces (card / glass / hairline rule) and lists.
 * Layouts compose these; the theme tokens decide how each one looks.
 */

import type { BulletItem, HexColor } from "./presentation-generator-types.js";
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

const BULLET_GLYPH: Record<ResolvedPresentationTheme["style"], [string, string]> = {
  studio: ["25A0", "2013"],
  midnight: ["25CF", "2013"],
  editorial: ["2014", "2013"]
};

/** Bullet list, fitted to the box. Glyphs take the accent color (OOXML extras pass). */
function renderBulletList(
  slide: PptxSlide,
  ctx: SlideRenderContext,
  bullets: BulletItem[],
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const { theme } = ctx;
  const flat = bullets.map((b) => `${b.icon ? `${b.icon} ` : ""}${b.text}`).join("\n");
  const top = fitFontSize(flat, { w: w - 0.35, h: h - bullets.length * 0.14 }, 20, 13, 1.3);
  const [glyph0, glyph1] = BULLET_GLYPH[theme.style];
  const items = bullets.map((b, i) => {
    const level = Math.min(3, Math.max(0, b.level ?? 0));
    return {
      text: `${b.icon ? `${b.icon}  ` : ""}${b.text}`,
      options: {
        fontSize: level === 0 ? top : Math.max(12, top - 3),
        bold: b.bold ?? false,
        color: level === 0 ? theme.textColor : theme.mutedColor,
        fontFace: theme.bodyFont,
        bullet: { characterCode: level === 0 ? glyph0 : glyph1, indent: 20 },
        indentLevel: level,
        paraSpaceBefore: i === 0 ? 0 : level === 0 ? 11 : 4
      }
    };
  });
  slide.addText(items, { x, y, w, h, margin: 0, valign: "top", lineSpacingMultiple: 1.12 });
}

export interface BulletCard {
  title: string;
  details: string[];
  icon?: string;
  bold?: boolean;
}

/**
 * Short top-level bullets (each optionally followed by sub-bullets) read
 * better as a card grid. Returns the grouping, or null when the list should
 * stay a list (too few/many items, long prose, or deep nesting).
 */
function bulletsAsCards(bullets: BulletItem[]): BulletCard[] | null {
  const cards: BulletCard[] = [];
  for (const b of bullets) {
    const level = b.level ?? 0;
    if (level === 0) {
      cards.push({ title: b.text, details: [], ...(b.icon ? { icon: b.icon } : {}) });
    } else if (level === 1 && cards.length > 0) {
      cards[cards.length - 1]!.details.push(b.text);
    } else {
      return null;
    }
  }
  if (cards.length < 2 || cards.length > 6) return null;
  const longest = Math.max(...cards.map((c) => c.title.length));
  const detailChars = Math.max(...cards.map((c) => c.details.join(" ").length));
  if (longest > 90 || detailChars > 160) return null;
  if (cards.length > 4 && longest > 60) return null;
  return cards;
}

/** Card grid: number kicker, title, optional detail lines. */
function renderCardGrid(
  slide: PptxSlide,
  ctx: SlideRenderContext,
  cards: BulletCard[],
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const { theme } = ctx;
  const n = cards.length;
  const cols = n === 4 ? 2 : n <= 3 ? n : 3;
  const rows = Math.ceil(n / cols);
  const gap = theme.style === "editorial" ? 0.45 : 0.24;
  const cardW = (w - gap * (cols - 1)) / cols;
  const cardH = Math.min((h - gap * (rows - 1)) / rows, rows === 1 ? 3.6 : 2.4);
  cards.forEach((card, i) => {
    const cx = x + (i % cols) * (cardW + gap);
    const cy = y + Math.floor(i / cols) * (cardH + gap);
    const pad = addSurface(slide, ctx, cx, cy, cardW, cardH);
    const innerX = cx + pad;
    const innerW = cardW - pad * 2;
    let ty = cy + (pad || 0.22);
    const kicker = card.icon ?? String(i + 1).padStart(2, "0");
    slide.addText(kicker, {
      ...textBase(ctx, theme.style === "editorial"),
      x: innerX,
      y: ty,
      w: innerW,
      h: 0.4,
      fontSize: theme.style === "editorial" ? 20 : 13,
      bold: theme.style !== "editorial",
      italic: theme.style === "editorial",
      color: ctx.accent
    });
    ty += theme.style === "editorial" ? 0.52 : 0.45;
    const remaining = cy + cardH - ty - (pad || 0.1);
    const titleBudget = card.details.length > 0 ? remaining * 0.5 : remaining;
    const titlePt = fitFontSize(
      card.title,
      { w: innerW, h: titleBudget },
      cols === 1 ? 24 : 19,
      13,
      1.2
    );
    const titleH = textHeight(card.title, titlePt, innerW, 1.2);
    slide.addText(card.title, {
      ...textBase(ctx, theme.style === "editorial"),
      x: innerX,
      y: ty,
      w: innerW,
      h: titleH + 0.06,
      fontSize: titlePt,
      bold: theme.headingBold,
      color: theme.textColor,
      lineSpacingMultiple: 1.05
    });
    if (card.details.length > 0) {
      const detail = card.details.join("\n");
      const detailY = ty + titleH + 0.14;
      const detailH = cy + cardH - detailY - (pad || 0.1);
      slide.addText(detail, {
        ...textBase(ctx),
        x: innerX,
        y: detailY,
        w: innerW,
        h: Math.max(0.3, detailH),
        fontSize: fitFontSize(detail, { w: innerW, h: detailH }, 14, 11, 1.3),
        color: theme.mutedColor,
        lineSpacingMultiple: 1.12
      });
    }
  });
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
  addFootnote,
  renderBulletList,
  bulletsAsCards,
  renderCardGrid
};

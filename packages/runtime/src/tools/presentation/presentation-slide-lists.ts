/** The slide kit's lists: a fitted bullet list, or a card grid for short points. */

import type { BulletItem } from "./presentation-generator-types.js";
import type { ResolvedPresentationTheme } from "./presentation-theme.js";
import {
  addSurface,
  fitFontSize,
  textBase,
  textHeight,
  type PptxSlide,
  type SlideRenderContext
} from "./presentation-slide-primitives.js";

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

export { renderBulletList, bulletsAsCards, renderCardGrid };

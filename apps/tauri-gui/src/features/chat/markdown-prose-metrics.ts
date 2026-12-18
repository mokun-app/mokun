/**
 * Transcript prose metrics — Swift `MarkdownText` / `InlineMarkdown` /
 * `HeadingBlock` / `BulletListBlock` / `NumberedListBlock` numbers.
 *
 * SwiftUI `.lineSpacing(x)` adds `x` between wrapped lines only; a single line
 * box is the face's natural height. CSS `line-height` spreads the extra space
 * as half-leading above and below every line. To keep block rhythm identical,
 * text blocks use `line-height = natural + lineSpacing` and trim half the
 * spacing off their outer edges (`textBlockTrim`), so the `VStack` spacings
 * below apply unchanged as CSS gaps.
 */

import { chatSize, typeScale } from "../../ui/theme/tokens.js";
import type { ProseFace } from "./prose-face.js";

/**
 * Palatino (and the bundled TeX Gyre Pagella) single-line box per point,
 * measured off Swift 33 at 18 pt: single-line list rows pitch 20 px + the
 * VStack spacing (bullets 25, numbered 34).
 * @provenance measured
 */
export const PROSE_LINE_BOX_RATIO = 1.11;

/**
 * Line box of the answer flow (AppKit text view) per point: wrapped pitch
 * 30.5 px at 19 pt = 19 × (1.295 + 0.03) + 0.28 × 19, and one-line list items
 * pitch 36 px = that + the 0.3 em item gap. SwiftUI `Text` (user bubble) keeps
 * `PROSE_LINE_BOX_RATIO`.
 * @provenance measured
 */
export const FLOW_LINE_BOX_RATIO = 1.295;

/**
 * Single-line box of the bundled Geist Sans per point (`line-height: normal`),
 * the body face of the Code surface.
 * @provenance measured
 */
export const SANS_LINE_BOX_RATIO = 1.3;

/**
 * Font leading AppKit adds between wrapped lines on top of `lineSpacing`
 * (wrapped pitch 26.8 px at 18 pt = 20 + 0.5 + 0.35 × 18).
 */
export const PROSE_LEADING_RATIO = 0.03;

/** The sans adds no AppKit font leading. */
function leadingRatio(face: ProseFace): number {
  return face === "sans" ? 0 : PROSE_LEADING_RATIO;
}

/** Answer prose `lineSpacingScale` (Swift `MokunType.answerLineSpacing`). */
export const PROSE_LINE_SPACING_SCALE = typeScale.answerLineSpacing;

/** Table cells use a tighter `lineSpacingScale` (Swift `TableBlock`). */
export const TABLE_LINE_SPACING_SCALE = 0.12;

/** Block-stack spacings (px) at a chat size; every gap is a ratio of that size. */
export function markdownSpacing(chatFontSize: number): {
  block: number;
  listItem: number;
} {
  return {
    block: round2(chatFontSize * typeScale.proseBlockGapEm),
    listItem: round2(chatFontSize * typeScale.listItemGapEm)
  };
}

/** Fixed list geometry (points ≈ CSS px at 1×). */
export const markdownLayout = {
  /** Nested list leading inset. */
  nestedIndent: 18,
  /** Marker → text. */
  markerGap: 6,
  /** Bullet marker frame width. */
  bulletWidth: 10,
  /** Numbered marker `minWidth` (trailing-aligned). */
  numberMinWidth: 20,
  /** Answer body → footer (`AssistantMessageRow` VStack). */
  answerStack: 8
} as const;

/** CSS line-height (px) for prose at `size` inside a chat set at `chatFontSize`. */
export function proseLineHeight(
  chatFontSize: number,
  size: number = chatFontSize,
  spacingScale: number = PROSE_LINE_SPACING_SCALE,
  boxRatio: number = FLOW_LINE_BOX_RATIO,
  face: ProseFace = "serif"
): number {
  const box = face === "sans" ? SANS_LINE_BOX_RATIO : boxRatio;
  return round2(size * (box + leadingRatio(face)) + chatFontSize * spacingScale);
}

/**
 * Negative block margin that trims the CSS half-leading back to the Swift
 * single-line box, so SwiftUI VStack spacings apply unchanged as CSS gaps.
 */
export function textBlockTrim(
  chatFontSize: number,
  spacingScale: number = PROSE_LINE_SPACING_SCALE,
  size: number = chatFontSize,
  face: ProseFace = "serif"
): number {
  return round2((size * leadingRatio(face) + chatFontSize * spacingScale) / 2);
}

/**
 * Trim for answer-flow text: AppKit adds `lineSpacing` below every line, the
 * last one of a block included, so only the font leading is trimmed and the
 * block pitch carries the spacing like the Mac.
 */
export function flowBlockTrim(size: number, face: ProseFace = "serif"): number {
  return round2((size * leadingRatio(face)) / 2);
}

/**
 * Fenced code line pitch per point of the code size: the Mac text view sets
 * 17 pt SF Mono on a 20 px pitch.
 * @provenance measured
 */
export const CODE_LINE_HEIGHT_RATIO = 1.18;

/** `HeadingBlock.headingFont` point size. */
export function headingFontSize(level: number, chatFontSize: number): number {
  if (level <= 1) return chatSize(chatFontSize, 8, 22, 30);
  if (level === 2) return chatSize(chatFontSize, 4, 18, 24);
  return chatSize(chatFontSize, 1, 15, 20);
}

/** `HeadingBlock.topPadding`. */
export function headingTopPadding(level: number): number {
  return level <= 1 ? 6 : 3;
}

/** `MokunIconSize.chat(fontSize, offset: -3)` — assistant footer glyphs. */
export function footerIconSize(chatFontSize: number): number {
  return chatSize(chatFontSize, -3, 12, 15);
}

/**
 * Phosphor em size that paints the footer glyph at the SF Symbol footprint:
 * a 15 pt semibold symbol measures ~16 px; Phosphor regular fills ~0.74 em.
 */
export function footerGlyphEm(chatFontSize: number): number {
  return Math.round(footerIconSize(chatFontSize) * 1.25);
}

/** `MokunType.chatChrome(fontSize, offset: -4, min: caption, max: bodySmall)`. */
export function footerLabelSize(chatFontSize: number): number {
  return chatSize(chatFontSize, -4, 11, 12);
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

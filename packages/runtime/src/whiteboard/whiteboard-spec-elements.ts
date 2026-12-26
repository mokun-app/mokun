/**
 * Whiteboard element normalization: clamped boxes, safe marks/links, flat
 * shorthand, and flow placement for elements without a position.
 * Browser-safe (bundled into the editor core).
 */

import { truncate } from "../utils/text-utils.js";
import { cutNotes, elementCuts } from "./whiteboard-field-cuts.js";
import { readAlign, readFont, readLineHeight, readTracking } from "./whiteboard-design.js";
import {
  contentText,
  estimateTextHeight,
  expandElementShorthand,
  hasExplicitBox
} from "./whiteboard-shorthand.js";
import { explainUnreadableElement } from "./whiteboard-element-forms.js";
import { flowSlot } from "./whiteboard-flow-layout.js";
import { readingNotes } from "./whiteboard-input-notes.js";
import { whiteboardPageName } from "./whiteboard-page-ref.js";
import { thinPoints } from "./whiteboard-geometry.js";
import { readShapeKind, shapeHoldsText } from "./whiteboard-shapes.js";
import { normalizeBlock, withCommonAttributes } from "./whiteboard-spec-blocks.js";
import {
  normalizeWhiteboardColor,
  WHITEBOARD_DEFAULT_TEXT_COLOR,
  WHITEBOARD_LIMITS,
  WHITEBOARD_STICKY_COLORS,
  type WhiteboardBox,
  type WhiteboardElement,
  type WhiteboardText
} from "./whiteboard-spec-types.js";
import { trimTrailing } from "../utils/char-trim.js";

export function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function clampCoordinate(value: unknown, fallback = 0): number {
  return clampNumber(
    value,
    WHITEBOARD_LIMITS.coordinateMin,
    WHITEBOARD_LIMITS.coordinateMax,
    fallback
  );
}

function clampFontSize(value: unknown): number {
  return Math.round(
    clampNumber(value, WHITEBOARD_LIMITS.fontSizeMin, WHITEBOARD_LIMITS.fontSizeMax, 16)
  );
}

export function truncateText(value: unknown, max: number): string {
  return typeof value === "string" ? truncate(value, max, "") : "";
}

let idCounter = 0;
export function assignId(prefix: string): string {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter.toString(36)}`;
}

export function optionalTweakId(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, 120) : undefined;
}

export function coerceId(value: unknown, prefix: string): string {
  if (typeof value === "string" && value.trim()) return value.trim().slice(0, 120);
  return assignId(prefix);
}

/**
 * Elements whose id the normalizer made up (the input named none). Such an id
 * is readable — derived from the words (`el_chatbots_assistenten`) — so a
 * model can copy it back, or rebuild it from the text, instead of
 * pattern-completing an opaque `el_muo1ciyd_z` into ids that do not exist.
 * A made-up id that collides is renumbered silently (`…_2`) when claimed.
 */
const madeUpIds = new WeakSet<object>();

export function hasMadeUpId(element: object): boolean {
  return madeUpIds.has(element);
}

/** First words of `text` as an id slug: ascii, lowercase, `_`-joined. */
export function idSlug(text: string): string {
  return trimTrailing(
    text
      .replace(/ß/g, "ss")
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
      .slice(0, 4)
      .join("_")
      .slice(0, 32),
    "_"
  );
}

/** The words an element shows (a card's title, a table's first cell) — what its readable id is made of. */
export function elementWords(element: WhiteboardElement): string {
  switch (element.kind) {
    case "text":
    case "sticky":
      return contentText(element.content);
    case "shape":
      return contentText(element.content ?? "") || element.shape;
    case "card":
      return element.title;
    case "table":
      return element.rows.flat().find((cell) => cell.trim()) ?? "";
    case "page":
      return element.title ?? whiteboardPageName(element.page);
    default:
      return "";
  }
}

/** `el_<words>` (or `el_<kind>`), marked made-up so claiming may renumber it. */
function giveReadableId(element: WhiteboardElement): WhiteboardElement {
  element.id = `el_${idSlug(elementWords(element)) || element.kind}`;
  madeUpIds.add(element);
  return element;
}

/** `base`, else `base_2`, `base_3`… — the first not in `taken`. */
export function uniqueElementId(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) {
    const candidate = `${base}_${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** Smallest width/height a box keeps: a size is never zero or negative. */
const MIN_BOX_SIZE = 1;

function clampSize(value: unknown, fallback: number): number {
  return clampNumber(
    value,
    MIN_BOX_SIZE,
    WHITEBOARD_LIMITS.coordinateMax,
    Math.max(MIN_BOX_SIZE, fallback)
  );
}

/** Clamp a box; missing fields keep `fallback` (so a partial box patches). */
export function normalizeBox(value: unknown, fallback: WhiteboardBox): WhiteboardBox {
  const raw = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  return {
    x: clampCoordinate(raw.x, fallback.x),
    y: clampCoordinate(raw.y, fallback.y),
    width: clampSize(raw.width, fallback.width),
    height: clampSize(raw.height, fallback.height)
  };
}

function isSafeHref(href: unknown): href is string {
  return typeof href === "string" && /^https:\/\//i.test(href.trim());
}

function normalizeMarks(value: unknown): WhiteboardText["marks"] | undefined {
  if (!Array.isArray(value)) return undefined;
  const marks: NonNullable<WhiteboardText["marks"]> = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const mark = raw as Record<string, unknown>;
    if (
      typeof mark.start !== "number" ||
      typeof mark.end !== "number" ||
      typeof mark.mark !== "string"
    ) {
      continue;
    }
    if (!["bold", "italic", "underline", "strike", "link"].includes(mark.mark)) continue;
    const href = mark.mark === "link" && isSafeHref(mark.href) ? mark.href.trim() : undefined;
    if (mark.mark === "link" && !href) continue; // javascript: and other schemes are dropped
    marks.push({
      start: Math.max(0, Math.floor(mark.start)),
      end: Math.max(0, Math.floor(mark.end)),
      mark: mark.mark as NonNullable<WhiteboardText["marks"]>[number]["mark"],
      ...(href ? { href } : {})
    });
  }
  return marks.length > 0 ? marks.slice(0, WHITEBOARD_LIMITS.textMarks) : undefined;
}

function normalizeContent(value: unknown): string | WhiteboardText {
  if (typeof value === "string") return truncateText(value, WHITEBOARD_LIMITS.textChars);
  if (value && typeof value === "object") {
    const raw = value as Record<string, unknown>;
    const text: WhiteboardText = {
      text: truncateText(raw.text, WHITEBOARD_LIMITS.textChars)
    };
    if (raw.list === "bullet" || raw.list === "number") text.list = raw.list;
    const marks = normalizeMarks(raw.marks);
    if (marks) text.marks = marks;
    return text;
  }
  return "";
}

/** Where an element without a position lands: under the frame's last element. */
export interface ElementPlacement {
  frameWidth: number;
  placed: ReadonlyArray<WhiteboardElement>;
  /** The board color the element sits on (default: the default board). */
  paper?: string;
}

export function normalizeElement(
  value: unknown,
  index: number,
  dropped: string[],
  placement?: ElementPlacement
): WhiteboardElement | null {
  if (!value || typeof value !== "object") {
    dropped.push(`element ${index + 1}: ${explainUnreadableElement(value)}`);
    return null;
  }
  const raw = expandElementShorthand(value) as Record<string, unknown>;
  const before = dropped.length;
  const element = normalizeKind(raw, index, dropped, placement);
  // Nothing more specific was said: explain what arrived and the form that works.
  if (!element && dropped.length === before)
    dropped.push(`element ${index + 1}: ${explainUnreadableElement(value)}`);
  if (!element) return null;
  dropped.push(...readingNotes(element, raw, index, placement?.paper));
  dropped.push(...cutNotes(`element ${index + 1}`, elementCuts(element.kind, raw)));
  const withCommon = withCommonAttributes(element, raw);
  return typeof raw.id === "string" && raw.id.trim() ? withCommon : giveReadableId(withCommon);
}

type Flowed =
  | ((size: { width?: number; height: number }) => {
      x: number;
      y: number;
      width: number;
      height: number;
    })
  | null;

/** A text element: styled words in a flowed or explicit box. */
function normalizeTextElement(
  raw: Record<string, unknown>,
  flowed: Flowed,
  placement: ElementPlacement | undefined
): WhiteboardElement {
  const colorTweak = optionalTweakId(raw.colorTweak);
  const sizeTweak = optionalTweakId(raw.sizeTweak);
  const font = readFont(raw.font);
  const align = readAlign(raw.align);
  const lineHeight = readLineHeight(raw.lineHeight);
  const tracking = readTracking(raw.tracking);
  const content = normalizeContent(raw.content);
  const fontSize = clampFontSize(raw.fontSize);
  const rawBox = raw.box && typeof raw.box === "object" ? (raw.box as Record<string, unknown>) : {};
  const width = typeof rawBox.width === "number" ? rawBox.width : undefined;
  const fallback = flowed
    ? flowed({
        ...(width !== undefined ? { width } : {}),
        height: estimateTextHeight(
          contentText(content),
          fontSize,
          width ?? Math.max(120, placement!.frameWidth - 48),
          lineHeight
        )
      })
    : {
        x: 40,
        y: 40,
        width: WHITEBOARD_LIMITS.defaultTextWidth,
        height: WHITEBOARD_LIMITS.defaultTextHeight
      };
  return {
    id: coerceId(raw.id, "el"),
    kind: "text",
    box: normalizeBox(raw.box, fallback),
    content,
    fontSize,
    color: normalizeWhiteboardColor(raw.color, WHITEBOARD_DEFAULT_TEXT_COLOR, "ink"),
    ...(font ? { font } : {}),
    ...(align ? { align } : {}),
    ...(lineHeight !== undefined ? { lineHeight } : {}),
    ...(tracking !== undefined ? { tracking } : {}),
    ...(colorTweak ? { colorTweak } : {}),
    ...(sizeTweak ? { sizeTweak } : {})
  };
}

/** A shape, optionally holding text. */
function normalizeShapeElement(raw: Record<string, unknown>, flowed: Flowed): WhiteboardElement {
  const shape = readShapeKind(raw.shape) ?? "rect";
  const content =
    shapeHoldsText(shape) && raw.content !== undefined ? normalizeContent(raw.content) : undefined;
  const hasText =
    content !== undefined && (typeof content === "string" ? content : content.text).length > 0;
  const textColor =
    typeof raw.textColor === "string" ? normalizeWhiteboardColor(raw.textColor, "", "ink") : "";
  const radius =
    typeof raw.radius === "number" && Number.isFinite(raw.radius)
      ? Math.max(0, Math.min(120, Math.round(raw.radius)))
      : undefined;
  const fillTweak = optionalTweakId(raw.fillTweak);
  return {
    id: coerceId(raw.id, "el"),
    kind: "shape",
    shape,
    box: normalizeBox(
      raw.box,
      flowed
        ? flowed(shape === "line" ? { width: 240, height: 8 } : { width: 240, height: 160 })
        : { x: 40, y: 40, width: 240, height: 160 }
    ),
    // A shape without a fill is white paper with an ink border (it may hold text).
    fill: normalizeWhiteboardColor(raw.fill, "#ffffff"),
    stroke: normalizeWhiteboardColor(raw.stroke, WHITEBOARD_DEFAULT_TEXT_COLOR, "ink"),
    strokeWidth: clampNumber(raw.strokeWidth, 0, 40, 2),
    ...(radius !== undefined ? { radius } : {}),
    ...(fillTweak ? { fillTweak } : {}),
    ...(hasText ? { content } : {}),
    // Text styling survives an empty shape: a new mind node or label is typed into next.
    ...(shape !== "line" && raw.fontSize !== undefined
      ? { fontSize: clampFontSize(raw.fontSize) }
      : {}),
    ...(shape !== "line" && textColor ? { textColor } : {}),
    ...(hasText && readAlign(raw.align) && readAlign(raw.align) !== "center"
      ? { align: readAlign(raw.align)! }
      : {}),
    ...(hasText && readFont(raw.font) ? { font: readFont(raw.font)! } : {}),
    ...(raw.mind === true && shape !== "line" ? { mind: true } : {})
  };
}

/** A pen stroke, thinned along its whole length. */
function normalizeStrokeElement(
  raw: Record<string, unknown>,
  index: number,
  dropped: string[]
): WhiteboardElement | null {
  if (!Array.isArray(raw.points) || raw.points.length === 0) {
    dropped.push(`element ${index + 1}: stroke without points`);
    return null;
  }
  // A long pen stroke is thinned along its whole length, never cut short.
  const points = thinPoints(
    raw.points
      .map((point) => {
        if (!point || typeof point !== "object") return null;
        const p = point as Record<string, unknown>;
        return { x: clampCoordinate(p.x), y: clampCoordinate(p.y) };
      })
      .filter((p): p is { x: number; y: number } => p !== null),
    WHITEBOARD_LIMITS.strokePoints
  );
  if (points.length === 0) {
    dropped.push(`element ${index + 1}: stroke without valid points`);
    return null;
  }
  return {
    id: coerceId(raw.id, "el"),
    kind: "stroke",
    points,
    color: normalizeWhiteboardColor(raw.color, WHITEBOARD_DEFAULT_TEXT_COLOR, "ink"),
    width: clampNumber(raw.width, 0.5, 40, 2),
    ...(raw.highlight === true ? { highlight: true } : {})
  };
}

/** A sticky note whose words shrink to fit its paper. */
function normalizeStickyElement(raw: Record<string, unknown>, flowed: Flowed): WhiteboardElement {
  const side = WHITEBOARD_LIMITS.defaultStickySize;
  const content = normalizeContent(raw.content);
  const box = normalizeBox(
    raw.box,
    flowed ? flowed({ width: side, height: side }) : { x: 40, y: 40, width: side, height: side }
  );
  return {
    id: coerceId(raw.id, "el"),
    kind: "sticky",
    box,
    content,
    color: normalizeWhiteboardColor(raw.color, WHITEBOARD_STICKY_COLORS.yellow!),
    // No size given (the model's shorthand): the note's words shrink to fit its paper, as in Miro.
    fontSize:
      raw.fontSize === undefined
        ? fitStickyFontSize(contentText(content), box)
        : Math.round(clampNumber(raw.fontSize, WHITEBOARD_LIMITS.fontSizeMin, 72, 18)),
    ...(readAlign(raw.align) && readAlign(raw.align) !== "center"
      ? { align: readAlign(raw.align)! }
      : {}),
    ...(readFont(raw.font) ? { font: readFont(raw.font)! } : {})
  };
}

/** An inline picture; remote and SVG sources are refused. */
function normalizeImageElement(
  raw: Record<string, unknown>,
  index: number,
  dropped: string[],
  flowed: Flowed
): WhiteboardElement | null {
  const src = typeof raw.src === "string" ? raw.src.trim() : "";
  if (!SAFE_IMAGE_SRC_RE.test(src) || src.length > WHITEBOARD_LIMITS.imageSrcChars) {
    dropped.push(
      `element ${index + 1}: image needs an inline data:image (png/jpeg/gif/webp) under the size cap`
    );
    return null;
  }
  const alt = truncateText(raw.alt, WHITEBOARD_LIMITS.imageAltChars).trim();
  return {
    id: coerceId(raw.id, "el"),
    kind: "image",
    box: normalizeBox(
      raw.box,
      flowed ? flowed({ width: 320, height: 220 }) : { x: 40, y: 40, width: 320, height: 220 }
    ),
    src,
    ...(alt ? { alt } : {})
  };
}

function normalizeKind(
  raw: Record<string, unknown>,
  index: number,
  dropped: string[],
  placement?: ElementPlacement
): WhiteboardElement | null {
  const kind = raw.kind;
  const flowed =
    placement && !hasExplicitBox(raw)
      ? (size: { width?: number; height: number }) =>
          flowSlot(placement.placed, placement.frameWidth, size)
      : null;
  if (kind === "text") return normalizeTextElement(raw, flowed, placement);
  if (kind === "shape") return normalizeShapeElement(raw, flowed);
  if (kind === "stroke") return normalizeStrokeElement(raw, index, dropped);
  if (kind === "sticky") return normalizeStickyElement(raw, flowed);
  if (kind === "image") return normalizeImageElement(raw, index, dropped, flowed);
  const block = normalizeBlock(raw, { flowed, normalizeBox, assignId, dropped, index });
  return block;
}

/** Inline pictures only: no remote fetch, no SVG (script-capable). */
const SAFE_IMAGE_SRC_RE = /^data:image\/(png|jpeg|gif|webp);base64,[A-Za-z0-9+/]+=*$/;

/**
 * Sticky paper padding (both sides) and line height, as the renderer and the layout hints use them.
 * Mirrors the sticky CSS in `whiteboard-render.ts` (`padding:16px`, `line-height:1.35`).
 * @provenance contract
 */
export const STICKY_PADDING = 32;
// @provenance contract
export const STICKY_LINE_HEIGHT = 1.35;

/** Largest size ≤ 18 (≥ 11) at which `text` fits the note. */
function fitStickyFontSize(text: string, box: { width: number; height: number }): number {
  for (let size = 18; size > 11; size -= 1) {
    const needed =
      estimateTextHeight(text, size, Math.max(20, box.width - STICKY_PADDING), STICKY_LINE_HEIGHT) +
      STICKY_PADDING;
    if (needed <= box.height * 1.05) return size;
  }
  return 11;
}

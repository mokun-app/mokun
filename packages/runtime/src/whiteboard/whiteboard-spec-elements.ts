/**
 * Whiteboard element normalization: clamped boxes, safe marks/links, flat
 * shorthand, and flow placement for elements without a position.
 * Browser-safe (bundled into the editor core).
 */

import { cutNotes, elementCuts } from "./whiteboard-field-cuts.js";
import { explainUnreadableElement } from "./whiteboard-element-forms.js";
import { flowSlot } from "./whiteboard-flow-layout.js";
import { contentText, expandElementShorthand, hasExplicitBox } from "./whiteboard-shorthand.js";
import { readingNotes } from "./whiteboard-input-notes.js";
import { whiteboardPageName } from "./whiteboard-page-ref.js";
import { normalizeBlock, withCommonAttributes } from "./whiteboard-spec-blocks.js";
import {
  normalizeImageElement,
  normalizeShapeElement,
  normalizeStickyElement,
  normalizeStrokeElement,
  normalizeTextElement
} from "./whiteboard-spec-kinds.js";
import { assignId, normalizeBox } from "./whiteboard-spec-values.js";
import type { WhiteboardElement } from "./whiteboard-spec-types.js";
import { trimTrailing } from "../utils/char-trim.js";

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

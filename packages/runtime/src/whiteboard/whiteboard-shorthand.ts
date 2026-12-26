/**
 * Whiteboard input shorthand. Local models struggle with deep
 * `{kind, box:{x,y,width,height}, content:{text,…}, fontSize}` chains, so the
 * normalizer also accepts the flat form a person would write:
 *
 *   {text: "Ideas", size: 28}                → text element, flowed into place
 *   {text: "…", x: 24, y: 80, w: 300}        → box from x/y/w/h (width/height too)
 *   {bullets: ["a", "b"]} / {numbered: […]}   → list text
 *   {text: "…", bold: true}                  → whole-text marks
 *   {shape: "ellipse", color: "#fef3bd"}     → shape (color = fill)
 *   {shape: "diamond", text: "Ship?"}        → shape holding centered text
 *   {points: […]}                            → pen stroke
 *   {sticky: "Idea", color: "pink"}          → sticky note (named or #hex paper)
 *   {sticky: true, text: "Idea"} / {sticky: {text, color, x, y}} → the same note
 *   {src: "data:image/png;base64,…"}         → picture (inline data only)
 *   {table: [["Goal","Owner"],["…","…"]]}    → table (rows of cells)
 *   {card: "Ship v2", assignee, due}         → task card
 *   {emoji: "🎉"}                            → emoji sticker
 *
 * An element without a position flows under the previous one in its frame
 * (`whiteboard-flow-layout.ts`), so a board of stacked notes needs no
 * coordinates at all.
 */

import { KNOWN_KINDS } from "./whiteboard-element-forms.js";
import { isRecord } from "../utils/unknown-record.js";
import { glyphWidthUnits } from "../utils/text-segmentation.js";

const BOX_KEYS = ["x", "y", "w", "h", "width", "height"] as const;
/** `{x, y, w, h}` / `{x, y, width, height}` at the top level → `box`. */
export function expandBoxShorthand(raw: Record<string, unknown>): Record<string, unknown> {
  if (isRecord(raw.box) && Object.keys(raw.box).length > 0) return raw;
  if (!BOX_KEYS.some((key) => raw[key] !== undefined)) return raw;
  const box: Record<string, unknown> = {};
  if (raw.x !== undefined) box.x = raw.x;
  if (raw.y !== undefined) box.y = raw.y;
  const width = raw.w ?? raw.width;
  const height = raw.h ?? raw.height;
  if (width !== undefined) box.width = width;
  if (height !== undefined) box.height = height;
  return { ...raw, box };
}

/** True when the raw element names any position (so it is not flowed). */
export function hasExplicitBox(raw: Record<string, unknown>): boolean {
  return isRecord(raw.box) && (raw.box.x !== undefined || raw.box.y !== undefined);
}

function stringList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const items = value
    .map((item) => (typeof item === "string" ? item.trim() : ""))
    .filter((item) => item.length > 0);
  return items.length > 0 ? items : null;
}

function without(raw: Record<string, unknown>, key: string): Record<string, unknown> {
  const next = { ...raw };
  delete next[key];
  return next;
}

/** Keys whose value may be the whole element (`{sticky: {text, color}}`) or a flag (`{sticky: true, text}`). */
const KIND_KEYS: Record<string, string> = {
  sticky: "sticky",
  note: "sticky",
  text: "text",
  shape: "shape",
  card: "card"
};
/** `shape` values that are element kinds, not geometries. */
const SHAPE_NAMED_KINDS: Record<string, string> = {
  sticky: "sticky",
  note: "sticky",
  "sticky note": "sticky",
  card: "card"
};
/** Keys that only wrap the element (`{element: {…}}`). */
const WRAPPER_KEYS = ["element", "item"];

/**
 * Models nest the element under its kind or a wrapper, or send the kind as a
 * flag. Lift both to the flat form: `{sticky: {text: "a", x: 1}}` and
 * `{sticky: true, text: "a", x: 1}` → `{kind: "sticky", content: "a", x: 1}`.
 */
function liftNestedElement(input: Record<string, unknown>): Record<string, unknown> {
  let raw = input;
  for (const key of WRAPPER_KEYS) {
    const inner = raw[key];
    if (isRecord(inner)) raw = { ...without(raw, key), ...inner };
  }
  for (const [key, kind] of Object.entries(KIND_KEYS)) {
    const inner = raw[key];
    if (inner === true && raw.kind === undefined) return { ...without(raw, key), kind };
    if (!isRecord(inner)) continue;
    const rest = without(raw, key);
    const lifted: Record<string, unknown> = { ...rest, ...inner, kind: rest.kind ?? kind };
    // `{shape: {type: "ellipse"}}`: the inner kind name is the shape.
    if (kind === "shape" && typeof lifted.shape !== "string") {
      const named = typeof inner.type === "string" ? inner.type : undefined;
      if (named) lifted.shape = named;
      else delete lifted.shape;
    }
    if (
      kind === "card" &&
      typeof lifted.card !== "string" &&
      lifted.title === undefined &&
      typeof inner.text === "string"
    ) {
      lifted.title = inner.text;
    }
    return lifted;
  }
  return raw;
}

/** Words sent under a label-ish key (`{label: "…"}`) when no text key is present. */
const TEXT_ALIASES = ["label", "body", "caption"];

function textAlias(raw: Record<string, unknown>): string | undefined {
  if (raw.content !== undefined) return undefined;
  for (const key of TEXT_ALIASES)
    if (typeof raw[key] === "string" && raw[key].trim()) return raw[key];
  return undefined;
}

/**
 * Expanded elements whose kind no key named: it was read from the words
 * alone (`{text: "…"}`, `{bullets}`, a lone emoji). `text` is also the words
 * key of every kind (`{sticky: true, text}`), so such a kind is a guess.
 */
const guessedKinds = new WeakSet<object>();

export function kindWasGuessed(expanded: object): boolean {
  return guessedKinds.has(expanded);
}

/**
 * Expanded elements read as text although they named no kind and carry a
 * width and height: the same shape is a sized text box in the editor and a
 * node box in a model's flowchart, so the reader keeps text and says so.
 */
const sizedTextGuesses = new WeakSet<object>();

export function sizedTextWasGuessed(expanded: object): boolean {
  return sizedTextGuesses.has(expanded);
}

/** Words plus an explicit width AND height, with no kind named. */
function hasFullSize(raw: RawElement, words: ElementWords): boolean {
  if (raw.mind === true || words.bullets || words.numbered || words.text === undefined)
    return false;
  const box = raw.box;
  return isRecord(box) && box.width !== undefined && box.height !== undefined;
}

/** The element kind `value` names (kind/type, a kind key, or a field only that kind has) — never one guessed from words. */
export function namedElementKind(value: unknown): string | undefined {
  const expanded = expandElementShorthand(value);
  return isRecord(expanded) && typeof expanded.kind === "string" && !guessedKinds.has(expanded)
    ? expanded.kind
    : undefined;
}

const EMOJI_ONLY_RE =
  /^(?:\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}|\p{Emoji_Modifier})*){1,3}$/u;

type RawElement = Record<string, unknown>;

/** The words an element carries: its `text`, else the sticky / note string, else an alias key. */
interface ElementWords {
  text: string | undefined;
  stickyText: string | undefined;
  bullets: string[] | null;
  numbered: string[] | null;
}

/** Names the element's kind from the keys it carries; `guessed` when only words suggested a text box. */
function resolveElementKind(
  rawIn: RawElement,
  words: ElementWords
): { raw: RawElement; guessed: boolean; sized: boolean } {
  let raw = rawIn;
  const { text, stickyText, bullets, numbered } = words;
  // `{type: "table", …}` / `{type: "sticky"}`: `type` names the kind when it is one.
  if (
    raw.kind === undefined &&
    typeof raw.type === "string" &&
    [...KNOWN_KINDS, "note"].includes(raw.type)
  )
    raw.kind = raw.type;
  if (raw.kind === "note") raw.kind = "sticky";
  // `{type: "mind"}`: the outline's own word for a mind-map node (`el_x mind roundRect`) — a shape.
  if (
    [raw.kind, raw.type].some(
      (value) => typeof value === "string" && value.trim().toLowerCase() === "mind"
    )
  ) {
    raw.kind = "shape";
    raw.mind = true;
    if (typeof raw.shape !== "string") raw.shape = "roundRect";
  }
  // A table's rows under any key a model reaches for.
  if (raw.kind === "table" && raw.rows === undefined) {
    const grid = [raw.table, raw.text, raw.data, raw.content, raw.cells].find(
      (value) => Array.isArray(value) && value.every(Array.isArray)
    );
    if (grid) raw.rows = grid;
  }
  let guessed = false;
  let sized = false;
  // Words that are only an emoji ("🎉") are an emoji sticker, not a text box.
  if (
    raw.kind === undefined &&
    typeof raw.text === "string" &&
    EMOJI_ONLY_RE.test(raw.text.trim())
  ) {
    raw.kind = "emoji";
    raw.emoji = raw.text.trim();
    guessed = true;
  }
  // `{shape: "sticky", text}` names a kind, not a geometry: a note, not a rect.
  const shapeKind =
    typeof raw.shape === "string" ? SHAPE_NAMED_KINDS[raw.shape.trim().toLowerCase()] : undefined;
  if (raw.kind === undefined && shapeKind) {
    raw = without(raw, "shape");
    raw.kind = shapeKind;
    if (shapeKind === "card" && raw.title === undefined && text !== undefined) raw.title = text;
  }
  if (raw.kind === undefined) {
    if (Array.isArray(raw.table)) {
      raw.kind = "table";
      if (raw.rows === undefined) raw.rows = raw.table;
    } else if (typeof raw.card === "string") {
      raw.kind = "card";
      if (raw.title === undefined) raw.title = raw.card;
    } else if (typeof raw.emoji === "string") raw.kind = "emoji";
    else if (stickyText !== undefined) raw.kind = "sticky";
    // Only a task card has an assignee or a due date: those fields name the kind.
    else if (raw.assignee !== undefined || raw.due !== undefined) raw.kind = "card";
    else if (typeof raw.src === "string") raw.kind = "image";
    else if (typeof raw.page === "string") raw.kind = "page";
    else if (Array.isArray(raw.points)) raw.kind = "stroke";
    else if (typeof raw.shape === "string") raw.kind = "shape";
    else if (text !== undefined || raw.content !== undefined || bullets || numbered) {
      raw.kind = "text";
      guessed = true;
      sized = hasFullSize(raw, words);
    }
  }
  // `{text, mind: true}`: only a shape is a mind-map node — the flag names the kind the words alone did not.
  if (raw.mind === true && guessed && raw.kind === "text") {
    raw.kind = "shape";
    raw.shape = "roundRect";
    guessed = false;
  }
  return { raw, guessed, sized };
}

/** Text and sticky elements: the words (or list) become `content`, and flat bold / italic flags become marks. */
function fillTextContent(raw: RawElement, words: ElementWords): void {
  const { text, bullets, numbered } = words;
  if ((raw.kind === "text" || raw.kind === "sticky") && raw.content === undefined) {
    if (bullets || numbered) {
      raw.content = {
        text: (bullets ?? numbered)!.join("\n"),
        list: bullets ? "bullet" : "number"
      };
    } else if (text !== undefined) {
      raw.content = text;
    }
  }
  if (raw.kind === "text" || raw.kind === "sticky") {
    if (raw.fontSize === undefined && raw.size !== undefined) raw.fontSize = raw.size;
    const marks = (["bold", "italic", "underline", "strike"] as const).filter(
      (mark) => raw[mark] === true
    );
    if (marks.length > 0) {
      const body =
        typeof raw.content === "string"
          ? raw.content
          : isRecord(raw.content)
            ? raw.content.text
            : "";
      const length = typeof body === "string" ? body.length : 0;
      const whole = marks.map((mark) => ({ start: 0, end: length, mark }));
      raw.content = isRecord(raw.content)
        ? {
            ...raw.content,
            marks: [
              ...(Array.isArray(raw.content.marks) ? (raw.content.marks as unknown[]) : []),
              ...whole
            ]
          }
        : { text: body, marks: whole };
    }
  }
}

/** A shape reads its flat `color` as fill, and its words as content. */
function fillShapeFields(rawIn: RawElement, text: string | undefined): RawElement {
  let raw = rawIn;
  if (raw.fill === undefined && typeof raw.color === "string") raw = { ...raw, fill: raw.color };
  if (raw.content === undefined && text !== undefined) raw.content = text;
  if (raw.fontSize === undefined && raw.size !== undefined) raw.fontSize = raw.size;
  return raw;
}

/** Flat element shorthand → the canonical raw element the normalizer reads. */
export function expandElementShorthand(value: unknown): unknown {
  if (!isRecord(value)) return value;
  const lifted: RawElement = expandBoxShorthand(liftNestedElement({ ...value }));
  const stickyText =
    typeof lifted.sticky === "string"
      ? lifted.sticky
      : typeof lifted.note === "string"
        ? lifted.note
        : undefined;
  const words: ElementWords = {
    text: typeof lifted.text === "string" ? lifted.text : (stickyText ?? textAlias(lifted)),
    stickyText,
    bullets: stringList(lifted.bullets),
    numbered: stringList(lifted.numbered)
  };
  const resolved = resolveElementKind(lifted, words);
  let raw = resolved.raw;
  fillTextContent(raw, words);
  if (raw.kind === "shape") raw = fillShapeFields(raw, words.text);
  if (resolved.guessed) guessedKinds.add(raw);
  if (resolved.sized) sizedTextGuesses.add(raw);
  return raw;
}

/** Plain text of a raw or normalized text content. */
export function contentText(content: unknown): string {
  if (typeof content === "string") return content;
  if (isRecord(content) && typeof content.text === "string") return content.text;
  return "";
}

/**
 * Rendered height of wrapped text — a width/char estimate, deliberately a bit
 * generous (0.55 em per glyph) so flowed boxes rarely clip.
 */
export function estimateTextHeight(
  text: string,
  fontSize: number,
  width: number,
  lineHeight = 1.3
): number {
  const charsPerLine = Math.max(1, Math.floor(width / (fontSize * 0.55)));
  const lines = (text || " ")
    .split("\n")
    .reduce(
      (total, line) => total + Math.max(1, Math.ceil(glyphWidthUnits(line) / charsPerLine)),
      0
    );
  return Math.ceil(lines * fontSize * lineHeight + 8);
}

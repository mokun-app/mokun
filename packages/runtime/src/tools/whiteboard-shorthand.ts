/**
 * Whiteboard input shorthand + flow layout. Local models struggle with deep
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
 * An element without a position flows under the previous one in its frame,
 * so a board of stacked notes needs no coordinates at all.
 */

import type { WhiteboardElement, WhiteboardFrame } from "./whiteboard-spec-types.js";
import { isRecord } from "../utils/unknown-record.js";
import { glyphWidthUnits } from "../utils/text-segmentation.js";

export interface FlowBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

const BOX_KEYS = ["x", "y", "w", "h", "width", "height"] as const;
const FLOW_INSET = 24; // @provenance design
const FLOW_GAP = 14; // @provenance design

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

export const WHITEBOARD_ELEMENT_FORMS =
  '{sticky: "Idea", color?: "yellow"} | {text: "…", size?} | {bullets: ["…"]} | {shape: "roundRect", text?} | ' +
  '{points: [{x, y}]} | {table: [["…"]]} | {card: "Title"} | {emoji: "🎉"} | {mindmap: "Topic", children: ["…"]}';

/** How a mind map is sent, and how a node is added to one — the one wording every note uses. */
export const WHITEBOARD_MIND_MAP_FORM =
  '{mindmap:"Topic", children:[{text:"Branch", children:["…"]}]}';
export const WHITEBOARD_MIND_NODE_OP = '{op:"add", parent:"<node>", text}';

/** Every element kind, exhaustive by type: a new kind cannot be forgotten here. */
const ELEMENT_KINDS: Record<WhiteboardElement["kind"], true> = {
  text: true,
  sticky: true,
  shape: true,
  stroke: true,
  image: true,
  table: true,
  card: true,
  emoji: true,
  page: true
};
const KNOWN_KINDS = Object.keys(ELEMENT_KINDS);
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

/**
 * Why an element could not be read, phrased as the fix: what arrived (its
 * keys), what went wrong with it, and the form that works. The model gets
 * this instead of a bare "unknown kind".
 */
export function explainUnreadableElement(value: unknown): string {
  if (!isRecord(value)) {
    return `is ${Array.isArray(value) ? "an array" : typeof value}, not an element object — send e.g. {sticky: "Idea"}`;
  }
  const keys = Object.keys(value);
  const got =
    keys.length > 0
      ? `got {${keys.slice(0, 8).join(", ")}${keys.length > 8 ? ", …" : ""}}`
      : "got {}";
  const kind =
    typeof value.kind === "string"
      ? value.kind
      : typeof value.type === "string"
        ? value.type
        : undefined;
  if (kind && !KNOWN_KINDS.includes(kind) && kind !== "note" && kind !== "mindmap") {
    return `${got}: kind "${kind}" is not a whiteboard kind — use one of ${WHITEBOARD_ELEMENT_FORMS}`;
  }
  for (const key of ["sticky", "note", "text"] as const) {
    const field = value[key];
    if (
      field !== undefined &&
      (typeof field !== "string" || !field.trim()) &&
      field !== true &&
      !isRecord(field)
    ) {
      return `${got}: \`${key}\` must hold the words as a string, e.g. {${key}: "Offline mode"}`;
    }
    if (field === true && !(typeof value.text === "string" && value.text.trim())) {
      return `${got}: \`${key}: true\` needs the words in \`text\` — or send {${key === "text" ? "text" : "sticky"}: "Offline mode"}`;
    }
  }
  const worded = ["title", "name", "description", "value", "message"].find(
    (key) => typeof value[key] === "string"
  );
  if (worded)
    return `${got}: put the words in \`text\` (or \`sticky\` for a note), e.g. {sticky: "${String(value[worded]).slice(0, 40)}"}`;
  return `${got}: no content to show — send one of ${WHITEBOARD_ELEMENT_FORMS}`;
}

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

/** Lowest box edge among placed elements (strokes have no box). */
function lowestEdge(placed: ReadonlyArray<object>, start: number): number {
  return placed.reduce((lowest, element) => {
    const box = "box" in element ? (element.box as FlowBox | undefined) : undefined;
    return box ? Math.max(lowest, box.y + box.height) : lowest;
  }, start);
}

/** Next free slot under the lowest element in a frame (frame-relative). */
export function flowSlot(
  placed: ReadonlyArray<object>,
  frameWidth: number,
  size: { height: number; width?: number }
): FlowBox {
  const bottom = lowestEdge(placed, FLOW_INSET - FLOW_GAP);
  const width = size.width ?? Math.max(120, frameWidth - FLOW_INSET * 2);
  return { x: FLOW_INSET, y: bottom + FLOW_GAP, width, height: size.height };
}

/** Frame height that holds every element plus the bottom inset. */
export function contentBottom(elements: ReadonlyArray<object>): number {
  return lowestEdge(elements, 0) + FLOW_INSET;
}

/** Frame width that holds every element plus the right inset. */
export function contentRight(elements: ReadonlyArray<object>): number {
  const right = elements.reduce<number>((edge, element) => {
    const box = "box" in element ? (element.box as FlowBox | undefined) : undefined;
    return box ? Math.max(edge, box.x + box.width) : edge;
  }, 0);
  return right + FLOW_INSET;
}

// MARK: frame flow

const BOARD_INSET = 40; // @provenance design
const FRAME_GAP = 60; // @provenance design
/**
 * Frames flow left → right and wrap past this board width (three default frames).
 * @provenance design
 */
const FRAME_ROW_WIDTH = 2400;

interface FlowRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Frames placed without a position flow into rows (left → right, wrapping at
 * FRAME_ROW_WIDTH) below every placed frame and `obstacles`. Runs once their
 * final sizes are known, so a frame that grew never covers the next one. A
 * frame carries its board-space strokes when it moves.
 */
export function flowFrames(
  frames: WhiteboardFrame[],
  isAuto: (frame: WhiteboardFrame) => boolean,
  obstacles: FlowRect[] = []
): void {
  const auto = frames.filter(isAuto);
  if (auto.length === 0) return;
  const fixed = [
    ...frames.filter((frame) => !isAuto(frame)).map((frame) => frame.box),
    ...obstacles
  ];
  const floor = fixed.reduce((bottom, rect) => Math.max(bottom, rect.y + rect.height), 0);
  let x = BOARD_INSET;
  let y = floor > 0 ? floor + FRAME_GAP : BOARD_INSET;
  let rowBottom = y;
  for (const frame of auto) {
    if (x > BOARD_INSET && x + frame.box.width > BOARD_INSET + FRAME_ROW_WIDTH) {
      x = BOARD_INSET;
      y = rowBottom + FRAME_GAP;
    }
    shiftFrame(frame, x - frame.box.x, y - frame.box.y);
    x += frame.box.width + FRAME_GAP;
    rowBottom = Math.max(rowBottom, y + frame.box.height);
  }
}

function shiftFrame(frame: WhiteboardFrame, dx: number, dy: number): void {
  if (dx === 0 && dy === 0) return;
  frame.box = { ...frame.box, x: frame.box.x + dx, y: frame.box.y + dy };
  // In place: an element keeps its identity (and its made-up-id mark) through the move.
  for (const element of frame.elements) {
    if (element.kind === "stroke")
      element.points = element.points.map((point) => ({ x: point.x + dx, y: point.y + dy }));
  }
}

/**
 * Frame box that also holds every non-stroke element, on every side. Items
 * placed left of / above the frame (negative frame coordinates) grow it
 * left / up: the frame's origin moves and the items shift with it, so
 * nothing moves on the board — no size alone could hold them.
 */
export function growFrameToContent(frame: {
  box: FlowBox;
  elements: ReadonlyArray<WhiteboardElement>;
}): void {
  let minX = Infinity;
  let minY = Infinity;
  for (const element of frame.elements) {
    if (element.kind === "stroke") continue;
    minX = Math.min(minX, element.box.x);
    minY = Math.min(minY, element.box.y);
  }
  const dx = minX < 0 ? FLOW_INSET - minX : 0;
  const dy = minY < 0 ? FLOW_INSET - minY : 0;
  if (dx > 0 || dy > 0) {
    frame.box = {
      x: frame.box.x - dx,
      y: frame.box.y - dy,
      width: frame.box.width + dx,
      height: frame.box.height + dy
    };
    for (const element of frame.elements) {
      if (element.kind !== "stroke")
        element.box = { ...element.box, x: element.box.x + dx, y: element.box.y + dy };
    }
  }
  const width = Math.max(frame.box.width, contentRight(frame.elements));
  const height = Math.max(frame.box.height, contentBottom(frame.elements));
  if (width !== frame.box.width || height !== frame.box.height)
    frame.box = { ...frame.box, width, height };
}

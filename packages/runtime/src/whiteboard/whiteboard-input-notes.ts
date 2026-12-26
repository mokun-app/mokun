/**
 * What the whiteboard normalizer tells the model about how it READ an element
 * that is on the board: a color it could not read (the kind's default was
 * used instead), or a kind it had to guess from the words while the color
 * could have meant either kind. These go to `dropped` — saved, but not as sent
 * — so no reading is ever silent. Browser-safe (bundled into the editor core).
 */

import { BOARD_SPEC_KEYS, edgeListsOutsideSpec } from "./whiteboard-input-coerce.js";
import { kindWasGuessed, sizedTextWasGuessed } from "./whiteboard-shorthand.js";
import { WHITEBOARD_MIND_MAP_FORM, WHITEBOARD_MIND_NODE_OP } from "./whiteboard-element-forms.js";
import { type WhiteboardElement } from "./whiteboard-spec-types.js";
import {
  isWhiteboardColor,
  normalizeWhiteboardColor,
  whiteboardContrast,
  WHITEBOARD_COLOR_NAMES,
  WHITEBOARD_DEFAULT_BOARD_COLOR
} from "./whiteboard-colors.js";

type Raw = Record<string, unknown>;

/** The color keys each kind reads (a shape's `color` is its `fill` by then). */
const COLOR_KEYS: Partial<Record<WhiteboardElement["kind"], readonly string[]>> = {
  text: ["color"],
  sticky: ["color"],
  stroke: ["color"],
  card: ["color"],
  shape: ["fill", "stroke", "textColor"]
};

/** Below this WCAG contrast a color on the board reads as paper, not as letters (the WCAG minimum for large text). */
const INK_MIN_CONTRAST = 3; // @provenance external

/** Colors the element was sent that the normalizer could not read. */
function unreadColors(kind: WhiteboardElement["kind"], raw: Raw): string[] {
  const unread = (COLOR_KEYS[kind] ?? [])
    .map((key) => raw[key])
    .filter(
      (value): value is string =>
        typeof value === "string" && value.trim().length > 0 && !isWhiteboardColor(value)
    );
  return [...new Set(unread)];
}

/**
 * A text whose kind was guessed from its words (`{text, color}`) while its
 * color could mean a note: a palette name that is one color as paper and
 * another as ink ("green"), or a color too light to read as letters on the board.
 */
function guessedTextColorIsAmbiguous(element: WhiteboardElement, raw: Raw, paper: string): boolean {
  if (element.kind !== "text" || !kindWasGuessed(raw)) return false;
  if (typeof raw.color !== "string" || !isWhiteboardColor(raw.color)) return false;
  const twoReadings =
    normalizeWhiteboardColor(raw.color, "", "paper") !==
    normalizeWhiteboardColor(raw.color, "", "ink");
  return (
    twoReadings ||
    whiteboardContrast(
      element.color,
      normalizeWhiteboardColor(paper, WHITEBOARD_DEFAULT_BOARD_COLOR)
    ) < INK_MIN_CONTRAST
  );
}

/** `subject` (an element, the board) was sent a color the normalizer could not read. */
export function unreadColorNote(subject: string, color: string): string {
  return `${subject}: color ${JSON.stringify(color)} is not a board color, so the default was used — send ${WHITEBOARD_COLOR_NAMES.join("|")} or #rrggbb`;
}

/** Notes on how `raw` (the expanded input) was read into `element`, numbered like every element note. */
export function readingNotes(
  element: WhiteboardElement,
  raw: Raw,
  index: number,
  paper = WHITEBOARD_DEFAULT_BOARD_COLOR
): string[] {
  const notes = unreadColors(element.kind, raw).map((color) =>
    unreadColorNote(`element ${index + 1}`, color)
  );
  if (guessedTextColorIsAmbiguous(element, raw, paper)) {
    // The forms the words could have meant: a note, or — for a tree of texts — ONE mind-map element (never a note per node).
    notes.push(
      `element ${index + 1}: no kind named, so this is plain text and its color inks the letters. ` +
        `A note: {sticky:"…", color} — convert: {op:"update", id, kind:"sticky"}. ` +
        `A mind map: ONE element ${WHITEBOARD_MIND_MAP_FORM} via {op:"add", frame, …}, then {op:"remove", id} these texts; ` +
        `add a node: ${WHITEBOARD_MIND_NODE_OP}`
    );
  }
  if (element.kind === "text" && sizedTextWasGuessed(raw)) {
    notes.push(
      `element ${index + 1}: no kind named, so it was read as text although it has a width and height. ` +
        `For a box, name it {shape:"roundRect", text}; a text needs no height`
    );
  }
  notes.push(...ignoredElementKeyNotes(raw, index));
  return notes;
}

/** Keys every element kind may carry (position, grouping, the edit op around it). */
const ELEMENT_COMMON_KEYS = [
  "id",
  "kind",
  "type",
  "op",
  "box",
  "x",
  "y",
  "w",
  "h",
  "width",
  "height",
  "rotation",
  "group",
  "locked",
  "remove",
  "delete"
];

/** What the element reader takes beyond the common keys: its own fields plus the flat shorthand. */
const ELEMENT_OWN_KEYS = [
  "text",
  "content",
  "label",
  "body",
  "caption",
  "bullets",
  "numbered",
  "list",
  "marks",
  "bold",
  "italic",
  "underline",
  "strike",
  "highlight",
  "size",
  "fontSize",
  "font",
  "align",
  "lineHeight",
  "tracking",
  "color",
  "fill",
  "stroke",
  "strokeWidth",
  "textColor",
  "radius",
  "colorTweak",
  "fillTweak",
  "sizeTweak",
  "shape",
  "mind",
  "sticky",
  "note",
  "card",
  "title",
  "assignee",
  "due",
  "emoji",
  "table",
  "rows",
  "data",
  "cells",
  "header",
  "points",
  "src",
  "alt",
  "page",
  "path",
  "ref",
  "missing",
  "device",
  "min",
  "max",
  "value",
  "parent",
  "parentId",
  "parent_id",
  "under",
  "children",
  "mindmap",
  "element",
  "item"
];

/** The keys the element reader takes (all kinds together). */
export const ELEMENT_KEYS: ReadonlySet<string> = new Set([
  ...ELEMENT_COMMON_KEYS,
  ...ELEMENT_OWN_KEYS
]);

/** What a frame reads; any other key of it is ignored. */
export const FRAME_KEYS: ReadonlySet<string> = new Set([
  "id",
  "name",
  "title",
  "op",
  "box",
  "x",
  "y",
  "w",
  "h",
  "width",
  "height",
  "elements",
  "notes",
  "tweakIds",
  "hidden",
  "locked",
  "font",
  "radius",
  "shadow",
  "remove",
  "delete"
]);

function ignoredKeys(raw: Raw, known: ReadonlySet<string>): string[] {
  return Object.keys(raw).filter((key) => !known.has(key) && raw[key] !== undefined);
}

/** An element (the expanded input) sent keys the reader does not use, with the keys it does. */
export function ignoredElementKeyNotes(raw: Raw, index: number): string[] {
  const extra = ignoredKeys(raw, ELEMENT_KEYS);
  if (extra.length === 0) return [];
  return [
    `element ${index + 1}: ${extra.join(", ")} ignored — an element reads ${ELEMENT_OWN_KEYS.filter(
      (name) => name !== "element" && name !== "item"
    ).join(", ")}, and its position as x, y, width, height`
  ];
}

/** A frame sent keys the reader does not use, with the keys it does. */
export function ignoredFrameKeyNotes(raw: Raw, index: number): string[] {
  const extra = ignoredKeys(raw, FRAME_KEYS);
  if (extra.length === 0) return [];
  return [
    `frame ${index + 1}: ${extra.join(", ")} ignored — a frame reads ${[...FRAME_KEYS]
      .filter((name) => name !== "remove" && name !== "delete" && name !== "op")
      .join(", ")}`
  ];
}

/** Aliases of the board color: read, but not a spec key worth naming. */
const BOARD_COLOR_ALIAS_SET = new Set([
  "background",
  "backgroundColor",
  "background_color",
  "bg",
  "bgColor",
  "schemaVersion"
]);

/** What a connector entry reads; any other key of it is ignored. */
export const CONNECTOR_KEYS: ReadonlySet<string> = new Set([
  "id",
  "from",
  "to",
  "fromPoint",
  "toPoint",
  "label",
  "labels",
  "waypoints",
  "shape",
  "fromSide",
  "toSide",
  "width",
  "dash",
  "anchor",
  "derived",
  "color",
  "style",
  "remove",
  "delete"
]);

const CONNECTOR_FORM = "{from, to, label}";

/**
 * Board-level keys of the spec input that the reader does not use: a list of
 * arrows under another name is read as `connectors` (and said so), anything
 * else is reported as ignored with the keys the spec does read, so the model
 * resends it where it belongs instead of believing it is on the board.
 * `only: "lifted"` gives just the arrow-list notes: the coercion that lifts
 * them runs before the normalizer, which then no longer sees the key.
 */
export function ignoredSpecKeyNotes(raw: Raw, only: "lifted" | "all" = "all"): string[] {
  const lifted = new Map(edgeListsOutsideSpec(raw).map((list) => [list.key, list.items.length]));
  const notes: string[] = [];
  for (const [key, value] of Object.entries(raw)) {
    if (BOARD_SPEC_KEYS.has(key) || value === undefined) continue;
    const arrows = lifted.get(key);
    if (arrows !== undefined) {
      notes.push(
        `whiteboard.${key}: ${arrows} arrow${arrows === 1 ? "" : "s"} read as connectors — arrows go in whiteboard.connectors as ${CONNECTOR_FORM}`
      );
      continue;
    }
    if (only === "lifted") continue;
    const count = Array.isArray(value) && value.length > 0 ? ` (${value.length} items)` : "";
    notes.push(
      `whiteboard.${key}${count} ignored — not on the board. The spec reads ${[...BOARD_SPEC_KEYS]
        .filter((name) => !BOARD_COLOR_ALIAS_SET.has(name))
        .join(", ")}; arrows are whiteboard.connectors as ${CONNECTOR_FORM}`
    );
  }
  return notes;
}

/** Connector entries (numbered from 1) with keys the reader does not use, one note per distinct key set. */
export function ignoredConnectorKeyNotes(entries: readonly unknown[]): string[] {
  const bySet = new Map<string, number[]>();
  entries.forEach((entry, index) => {
    if (entry === null || typeof entry !== "object" || Array.isArray(entry)) return;
    const extra = Object.keys(entry).filter((key) => !CONNECTOR_KEYS.has(key));
    if (extra.length === 0) return;
    const key = extra.join(", ");
    bySet.set(key, [...(bySet.get(key) ?? []), index + 1]);
  });
  return [...bySet].map(
    ([keys, numbers]) =>
      `connector${numbers.length === 1 ? "" : "s"} ${numbers.slice(0, 6).join(", ")}${numbers.length > 6 ? " …" : ""}: ${keys} ignored — a connector reads ${[...CONNECTOR_KEYS].filter((name) => name !== "remove" && name !== "delete").join(", ")}`
  );
}

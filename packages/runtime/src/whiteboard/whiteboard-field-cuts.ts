/**
 * What a whiteboard field limit cuts. The normalizer keeps at most
 * `WHITEBOARD_LIMITS` of a field; this module says which field of which input
 * lost how much, so no cut is silent. Browser-safe (bundled into the editor
 * core).
 */

import { expandElementShorthand } from "./whiteboard-shorthand.js";
import { WHITEBOARD_LIMITS } from "./whiteboard-spec-types.js";
import { isRecord } from "../utils/unknown-record.js";

export interface WhiteboardFieldCut {
  field: string;
  kept: number;
  /** Length or count as sent (the longest one when `count` fields were cut). */
  given: number;
  unit: "characters" | "rows" | "columns" | "items";
  /** How many fields of this name were cut, when more than one. */
  count?: number;
}

type Raw = Record<string, unknown>;

/** A cut of one field: empty when `value` fits. */
function chars(field: string, value: unknown, limit: number): WhiteboardFieldCut[] {
  const length =
    typeof value === "string" ? value.length : typeof value === "number" ? String(value).length : 0;
  return length > limit ? [{ field, kept: limit, given: length, unit: "characters" }] : [];
}

function entries(
  field: string,
  value: unknown,
  limit: number,
  unit: WhiteboardFieldCut["unit"] = "items"
): WhiteboardFieldCut[] {
  const length = Array.isArray(value) ? value.length : 0;
  return length > limit ? [{ field, kept: limit, given: length, unit }] : [];
}

const trimmed = (value: unknown): unknown => (typeof value === "string" ? value.trim() : value);

function contentCuts(content: unknown): WhiteboardFieldCut[] {
  if (!isRecord(content)) return chars("text", content, WHITEBOARD_LIMITS.textChars);
  return [
    ...chars("text", content.text, WHITEBOARD_LIMITS.textChars),
    ...entries("formatting marks", content.marks, WHITEBOARD_LIMITS.textMarks)
  ];
}

function tableCuts(value: unknown): WhiteboardFieldCut[] {
  const table: unknown[] = Array.isArray(value) ? value : [];
  const rows = table.map((row): unknown[] => (Array.isArray(row) ? row : [row]));
  const widest = Math.max(0, ...rows.map((row) => row.length));
  const cells = rows
    .slice(0, WHITEBOARD_LIMITS.tableRows)
    .flatMap((row): unknown[] => row.slice(0, WHITEBOARD_LIMITS.tableCols))
    .flatMap((cell) => chars("table cell", cell, WHITEBOARD_LIMITS.cellChars));
  const longest = cells.reduce((most, cell) => Math.max(most, cell.given), 0);
  return [
    ...entries("table", rows, WHITEBOARD_LIMITS.tableRows, "rows"),
    ...(widest > WHITEBOARD_LIMITS.tableCols
      ? [
          {
            field: "table",
            kept: WHITEBOARD_LIMITS.tableCols,
            given: widest,
            unit: "columns" as const
          }
        ]
      : []),
    ...(cells.length > 0
      ? [{ ...cells[0]!, given: longest, ...(cells.length > 1 ? { count: cells.length } : {}) }]
      : [])
  ];
}

/** A card without a title shows its first text line as one. */
function cardCuts(raw: Raw): WhiteboardFieldCut[] {
  const titled = raw.title ?? raw.content;
  const title =
    (typeof titled === "string" && titled.trim()) || typeof titled === "number"
      ? titled
      : typeof raw.text === "string"
        ? raw.text.trim().split("\n")[0]
        : undefined;
  return [
    ...chars("card title", title, WHITEBOARD_LIMITS.cardTitleChars),
    ...chars("card text", trimmed(raw.text), WHITEBOARD_LIMITS.cardTextChars),
    ...chars("assignee", trimmed(raw.assignee), WHITEBOARD_LIMITS.assigneeChars)
  ];
}

/** The fields of one element (as sent, shorthand expanded) its kind cuts. */
export function elementCuts(kind: unknown, raw: Raw): WhiteboardFieldCut[] {
  switch (kind) {
    case "text":
    case "sticky":
      return contentCuts(raw.content);
    case "shape":
      return raw.shape === "line" ? [] : contentCuts(raw.content);
    case "card":
      return cardCuts(raw);
    case "table":
      return tableCuts(raw.rows);
    case "image":
      return chars("image description", trimmed(raw.alt), WHITEBOARD_LIMITS.imageAltChars);
    case "page":
      return chars("page title", trimmed(raw.title), WHITEBOARD_LIMITS.pageTitleChars);
    default:
      return [];
  }
}

export function frameCuts(raw: Raw): WhiteboardFieldCut[] {
  return [
    ...chars("name", trimmed(raw.name), WHITEBOARD_LIMITS.frameNameChars),
    ...chars("notes", raw.notes, WHITEBOARD_LIMITS.notesChars)
  ];
}

export function connectorCuts(raw: Raw): WhiteboardFieldCut[] {
  const labels: unknown[] = Array.isArray(raw.labels) ? raw.labels : [raw.label];
  return [
    ...labels.flatMap((label) =>
      chars(
        "label",
        trimmed(isRecord(label) ? label.text : label),
        WHITEBOARD_LIMITS.connectorLabelChars
      )
    ),
    ...entries("labels", raw.labels, WHITEBOARD_LIMITS.connectorLabels),
    ...entries("waypoints", raw.waypoints, WHITEBOARD_LIMITS.waypoints),
    ...chars("anchor", trimmed(raw.anchor), WHITEBOARD_LIMITS.anchorChars)
  ];
}

export function commentCuts(raw: Raw): WhiteboardFieldCut[] {
  return chars("comment", raw.text, WHITEBOARD_LIMITS.commentChars);
}

export function titleCuts(title: unknown): WhiteboardFieldCut[] {
  return chars("title", trimmed(title), WHITEBOARD_LIMITS.boardTitleChars);
}

export function tweakCuts(label: unknown): WhiteboardFieldCut[] {
  return chars("tweak label", trimmed(label), WHITEBOARD_LIMITS.tweakLabelChars);
}

export function mindNodeCuts(text: string): WhiteboardFieldCut[] {
  return chars("mind-map node text", text, WHITEBOARD_LIMITS.mindNodeChars);
}

/** The notes the model reads about cuts at `where` (`element 3`, `frame 1`, `board`). */
export function cutNotes(where: string, cuts: readonly WhiteboardFieldCut[]): string[] {
  return cuts.map(
    ({ field, kept, given, unit, count }) =>
      `${where}: ${count ? `${count}× ` : ""}${field} cut to ${kept} of ${given} ${unit} — shorten it or split it`
  );
}

/** Which of several connectors a note is about: its ends as sent, else its id. */
export function connectorName(raw: Raw): string {
  const end = (value: unknown) =>
    String(isRecord(value) ? (value.id ?? "a point") : value).slice(0, 40);
  return raw.from === undefined && raw.to === undefined
    ? `connector "${String(raw.id).slice(0, 40)}"`
    : `connector ${end(raw.from ?? "a point")} → ${end(raw.to ?? "a point")}`;
}

/** A cut with the id of the item it happened on (none: the board's own title). */
export type WhiteboardSpecCut = WhiteboardFieldCut & { id?: string };

/** Every field a whole spec would lose on its way into the saved board. */
export function whiteboardFieldCuts(input: unknown): WhiteboardSpecCut[] {
  if (!isRecord(input)) return [];
  const list = (value: unknown): Raw[] => (Array.isArray(value) ? value.filter(isRecord) : []);
  const on = (item: Raw, cuts: WhiteboardFieldCut[]): WhiteboardSpecCut[] =>
    typeof item.id === "string" ? cuts.map((cut) => ({ ...cut, id: item.id as string })) : cuts;
  const element = (item: Raw) => {
    const raw = expandElementShorthand(item) as Raw;
    return on(item, elementCuts(raw.kind, raw));
  };
  const frames = list(input.frames);
  return [
    ...titleCuts(input.title),
    ...frames.flatMap((frame) => on(frame, frameCuts(frame))),
    ...frames.flatMap((frame) => list(frame.elements).flatMap(element)),
    ...list(input.elements).flatMap(element),
    ...list(input.connectors).flatMap((item) => on(item, connectorCuts(item))),
    ...list(input.comments).flatMap((item) => on(item, commentCuts(item)))
  ];
}

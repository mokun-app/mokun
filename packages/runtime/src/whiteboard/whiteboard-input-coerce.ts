/**
 * Local models JSON-stringify nested arrays and objects ("frames": "[{…}]",
 * "to": "{\"x\":5,\"y\":5}"). Every whiteboard entry point (spec normalizer,
 * merge, ops, mind-map split) reads its input through this one pass, so no
 * `Array.isArray` downstream silently discards a stringified list. Only
 * STRUCTURAL keys are parsed — words the user wrote ("[draft] {idea}") stay
 * text. Browser-safe (bundled into the editor core).
 */

import { coerceJsonArray, coerceJsonObject } from "../utils/tool-arg-utils.js";
import { isRecord } from "../utils/unknown-record.js";
import { namedElementKind } from "./whiteboard-shorthand.js";

/** Keys whose value is a list or an object in the whiteboard spec / ops. */
const STRUCTURAL_KEYS = new Set([
  "frames",
  "elements",
  "connectors",
  "comments",
  "tweaks",
  "tweakIds",
  "points",
  "waypoints",
  "labels",
  "marks",
  "box",
  "board",
  "anchor",
  "from",
  "to",
  "fromPoint",
  "toPoint",
  "votes",
  "reactions",
  "table",
  "ops"
]);

/** Lists whose items are objects: a stringified item is parsed too. */
const OBJECT_LISTS = new Set([
  "frames",
  "elements",
  "connectors",
  "comments",
  "tweaks",
  "points",
  "waypoints",
  "ops"
]);

const MAX_DEPTH = 12; // @provenance cap

/** A JSON array/object string parsed; anything else (including invalid JSON) unchanged. */
export function parseJsonText(value: unknown, only?: "object"): unknown {
  if (typeof value !== "string") return value;
  const trimmed = value.trim();
  if (trimmed.startsWith("{")) return coerceJsonObject(trimmed) ?? value;
  if (only === "object" || !trimmed.startsWith("[")) return value;
  const list = coerceJsonArray(trimmed);
  return list.length > 0 || /^\[\s*\]$/.test(trimmed) ? list : value;
}

function walk(value: unknown, depth: number): unknown {
  if (depth > MAX_DEPTH || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    let changed = false;
    const out = value.map((item) => {
      const next = walk(item, depth + 1);
      if (next !== item) changed = true;
      return next;
    });
    return changed ? out : value;
  }
  const record = value as Record<string, unknown>;
  let out: Record<string, unknown> | undefined;
  for (const [key, entry] of Object.entries(record)) {
    let next = STRUCTURAL_KEYS.has(key) ? parseJsonText(entry) : entry;
    if (Array.isArray(next) && OBJECT_LISTS.has(key)) {
      const items = next.map((item) => parseJsonText(item, "object"));
      if (items.some((item, index) => item !== (next as unknown[])[index])) next = items;
    }
    next = walk(next, depth + 1);
    if (next !== entry) {
      out ??= { ...record };
      out[key] = next;
    }
  }
  return out ?? record;
}

type Raw = Record<string, unknown>;

/** Words models use for the board color. */
const BOARD_COLOR_ALIASES = ["background", "backgroundColor", "background_color", "bg", "bgColor"];
/** Spec keys a model nests under `board` ({board: {title, frames}}): they belong one level up. */
const SPEC_KEYS_UNDER_BOARD = ["title", "frames", "elements", "connectors", "tweaks", "comments"];

/** `record` without `keys`. */
export function without(record: Raw, keys: ReadonlyArray<string>): Raw {
  const next = { ...record };
  for (const key of keys) delete next[key];
  return next;
}

/**
 * The board part of a spec in the shapes models send: `background` (and
 * kin) is the board color — at the top level or inside `board` — and spec
 * keys nested under `board` are lifted to where they belong. Otherwise they
 * would be dropped without a word, and the model re-sends the board forever.
 */
function reshapeBoard(record: Raw): Raw {
  const isSpec = ["board", "frames", "elements", "title"].some((key) => record[key] !== undefined);
  const topAlias = BOARD_COLOR_ALIASES.find((key) => typeof record[key] === "string");
  if (!isSpec || (!isRecord(record.board) && !topAlias)) return record;
  let next = record;
  let board: Raw = isRecord(record.board) ? record.board : {};
  const boardAlias = BOARD_COLOR_ALIASES.find((key) => typeof board[key] === "string");
  const color =
    board.color ?? (boardAlias ? board[boardAlias] : topAlias ? record[topAlias] : undefined);
  if (color !== undefined) board = { ...without(board, BOARD_COLOR_ALIASES), color };
  for (const key of SPEC_KEYS_UNDER_BOARD) {
    if (board[key] === undefined) continue;
    if (next[key] === undefined) next = { ...next, [key]: board[key] };
    board = without(board, [key]);
  }
  return { ...without(next, BOARD_COLOR_ALIASES), board };
}

/** Board-wide lists a model nests in a frame ({frames: [{elements, connectors}]}). */
const BOARD_LISTS_UNDER_FRAME = ["connectors", "comments"];

/**
 * Connectors and comments live on the board — their ends resolve board-wide by
 * id or words — but a model drawing one frame writes them inside it. They are
 * appended to the board's own list (a flowchart's labeled arrows left in
 * `frames[0].connectors` would be saved without a single one, reported as
 * created).
 */
function liftFrameLists(record: Raw): Raw {
  if (!Array.isArray(record.frames)) return record;
  let next = record;
  const frames = (record.frames as unknown[]).map((frame) => {
    if (!isRecord(frame) || !BOARD_LISTS_UNDER_FRAME.some((key) => Array.isArray(frame[key])))
      return frame;
    for (const key of BOARD_LISTS_UNDER_FRAME) {
      if (!Array.isArray(frame[key])) continue;
      const own = Array.isArray(next[key]) ? (next[key] as unknown[]) : [];
      next = { ...next, [key]: [...own, ...(frame[key] as unknown[])] };
    }
    return without(frame, BOARD_LISTS_UNDER_FRAME);
  });
  return next === record ? record : { ...next, frames };
}

const CONNECTOR_KINDS = new Set(["connector", "connection", "arrow", "edge"]);

/**
 * An element entry that is really a connector: `{connect: {from, to, label}}`,
 * `{kind|type: "arrow", from, to}`, or `{from, to}` naming no element kind.
 * Models send a flowchart's arrows as `{id, connect: {…}}` items in a frame's
 * elements; they must not be refused as unreadable elements.
 */
function connectorOf(element: unknown): Raw | undefined {
  if (!isRecord(element)) return undefined;
  if (isRecord(element.connect)) return { ...without(element, ["connect"]), ...element.connect };
  if (element.from === undefined || element.to === undefined) return undefined;
  const kind = element.kind ?? element.type;
  if (typeof kind === "string" && CONNECTOR_KINDS.has(kind.toLowerCase()))
    return without(element, ["kind", "type"]);
  return kind === undefined && namedElementKind(element) === undefined ? element : undefined;
}

/** Connector-shaped element entries (board or frame) moved to the board's connectors. */
function liftConnectorElements(record: Raw): Raw {
  const found: Raw[] = [];
  const split = (list: unknown): unknown => {
    if (!Array.isArray(list)) return list;
    const kept = list.filter((element) => {
      const connector = connectorOf(element);
      if (connector) found.push(connector);
      return !connector;
    });
    return kept.length === list.length ? list : kept;
  };
  const elements = split(record.elements);
  const frames = Array.isArray(record.frames)
    ? (record.frames as unknown[]).map((frame) => {
        if (!isRecord(frame)) return frame;
        const frameElements = split(frame.elements);
        return frameElements === frame.elements ? frame : { ...frame, elements: frameElements };
      })
    : record.frames;
  if (found.length === 0) return record;
  const own = Array.isArray(record.connectors) ? (record.connectors as unknown[]) : [];
  return {
    ...record,
    ...(elements !== undefined ? { elements } : {}),
    ...(frames !== undefined ? { frames } : {}),
    connectors: [...own, ...found]
  };
}

/** Board-level keys the spec reader uses, besides the board color aliases. */
export const BOARD_SPEC_KEYS: ReadonlySet<string> = new Set([
  "schemaVersion",
  "title",
  "board",
  "tweaks",
  "frames",
  "elements",
  "connectors",
  "comments",
  "votes",
  "reactions",
  ...BOARD_COLOR_ALIASES
]);

/** A non-empty list whose every item is connector-shaped: endpoints `from` and `to`, no element kind. */
function edgeItems(value: unknown): Raw[] | undefined {
  const list = parseJsonText(value);
  if (!Array.isArray(list) || list.length === 0) return undefined;
  const items = list.map((item) => connectorOf(parseJsonText(item, "object")));
  return items.every((item): item is Raw => item !== undefined) ? items : undefined;
}

/** The board-level keys outside the spec that hold a list of arrows, with the arrows. */
export function edgeListsOutsideSpec(record: Raw): Array<{ key: string; items: Raw[] }> {
  const found: Array<{ key: string; items: Raw[] }> = [];
  for (const key of Object.keys(record)) {
    if (BOARD_SPEC_KEYS.has(key)) continue;
    const items = edgeItems(record[key]);
    if (items) found.push({ key, items });
  }
  return found;
}

/** Arrows a model keeps under a key of its own (`connections`, `edges`) join the board's connectors. */
function liftEdgeLists(record: Raw): Raw {
  const lists = edgeListsOutsideSpec(record);
  if (lists.length === 0) return record;
  const own = Array.isArray(record.connectors) ? (record.connectors as unknown[]) : [];
  return {
    ...without(
      record,
      lists.map((list) => list.key)
    ),
    connectors: [...own, ...lists.flatMap((list) => list.items)]
  };
}

/** The input with stringified structural lists/objects parsed (copy-on-write). */
export function coerceWhiteboardInput<T>(value: T): T {
  const walked = walk(parseJsonText(value), 0);
  return (
    isRecord(walked)
      ? liftEdgeLists(liftConnectorElements(liftFrameLists(reshapeBoard(walked))))
      : walked
  ) as T;
}

/**
 * `splitMindMapInput` pulls every map — shorthand items, maps named on a
 * frame or the board, trees linked by `parent` / `children` ids — out of a
 * full board input as `add` ops.
 */

import { isRecord } from "../utils/unknown-record.js";
import { coerceWhiteboardInput, parseJsonText } from "./whiteboard-input-coerce.js";
import { linkListTrees } from "./whiteboard-mindmap-links.js";
import {
  childEntries,
  isMindMapInput,
  looseWords,
  MIND_KEYS,
  mindKindKeys,
  nodeWords,
  parseMindMapInput,
  treeWords
} from "./whiteboard-mindmap-read.js";
import { namedElementKind } from "./whiteboard-shorthand.js";

type Raw = Record<string, unknown>;

/** Local models JSON-stringify arrays and objects: accept both forms. */
const coerceJson = (value: unknown): unknown => parseJsonText(value);

/** A board input with its maps pulled out as ops, applied after the rest through the ops plane. */
export interface MindMapSplit {
  rest: Raw;
  ops: Raw[];
  /** How each op is named in errors and notes (`mindmap 2`, `frame "Ideen" item "Risiken"`). */
  labels: string[];
  /** How the input was read: saved, but not as sent. */
  notes: string[];
}

function without(record: Raw, keys: ReadonlyArray<string>): Raw {
  const next = { ...record };
  for (const key of keys) delete next[key];
  return next;
}

/**
 * Maps a frame or the whole board names on itself — `{mindmap: "Topic",
 * children}` or `{type: "mindmap", name, children}` — with the keys they
 * take from it. The children beside a mind marker are the map's, never lost.
 */
function namedMaps(record: Raw): { items: Raw[]; keys: string[] } | undefined {
  const key = MIND_KEYS.find((item) => record[item] !== undefined && record[item] !== false);
  const kinds = mindKindKeys(record);
  const childKey = childEntries(record).key;
  if (!key && !(kinds.length > 0 && childKey)) return undefined;
  const value = key ? coerceJson(record[key]) : undefined;
  if (Array.isArray(value))
    return { items: (value as unknown[]).map((item) => ({ mindmap: item })), keys: [key!] };
  const topic =
    typeof value === "string" || isRecord(value) ? value : nodeWords(without(record, MIND_KEYS));
  return {
    items: [{ mindmap: topic ?? true, ...(childKey ? { children: record[childKey] } : {}) }],
    keys: [...(key ? [key] : []), ...kinds, ...(childKey ? [childKey] : [])]
  };
}

function endRef(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value.trim();
  return isRecord(value) && typeof value.id === "string" ? value.id : undefined;
}

/** What one split collects: maps to add, ops that wait for them, notes, and the linked-tree facts. */
interface MapScan {
  maps: Raw[];
  later: Array<{ op: Raw; label: string }>;
  notes: string[];
  linkedIds: Set<string>;
  treeEdges: Set<string>;
}

/** One list read for links; its deferred items go to `later` once the frame they belong to has its ref. */
function linkElements(
  scan: MapScan,
  elements: unknown,
  where: string
): { items?: unknown[]; deferred: Raw[] } {
  const list = coerceJson(elements);
  if (!Array.isArray(list)) return { deferred: [] };
  const linked = linkListTrees(list, where);
  scan.notes.push(...linked.notes);
  for (const id of linked.ids) scan.linkedIds.add(id);
  for (const [from, to] of linked.edges) scan.treeEdges.add(`${from}\u0000${to}`);
  return { items: linked.items, deferred: linked.deferred };
}

function deferItems(
  scan: MapScan,
  deferred: Raw[],
  where: string,
  frameRef: string | undefined
): void {
  for (const item of deferred) {
    scan.later.push({
      op: { ...item, op: "add", frame: frameRef ?? "board" },
      label: `${where} item "${nodeWords(item) ?? "?"}"`
    });
  }
}

/** Moves the mind maps of a list into `scan.maps`; what is left in the list is returned. */
function pullMaps(
  scan: MapScan,
  list: unknown[] | undefined,
  frameRef: string | undefined,
  where: string
): unknown[] | undefined {
  if (!list || !list.some(isMindMapInput)) return list;
  const words = new Set<string>();
  for (const item of list.filter(isMindMapInput)) {
    scan.maps.push({ ...item, op: "add", frame: frameRef ?? "board" });
    // Below the topic only: a heading with the topic's words above its map is a heading.
    for (const child of parseMindMapInput(item).tree?.children ?? []) treeWords(child, words);
  }
  // A plain text (no kind named) beside the map with a branch's very words is that node sent twice: not added again.
  const repeats = list.filter(
    (item) =>
      !isMindMapInput(item) &&
      isRecord(item) &&
      namedElementKind(item) === undefined &&
      words.has(looseWords(nodeWords(item) ?? ""))
  );
  if (repeats.length > 0) {
    const colored = repeats.some((item) => isRecord(item) && item.color !== undefined);
    scan.notes.push(
      `${where}: ${repeats.length} plain text(s) repeat the words of mind-map nodes, so they are those nodes, not added twice` +
        (colored ? " (the map's branch colors replace theirs)" : "")
    );
  }
  return list.filter((item) => !isMindMapInput(item) && !repeats.includes(item));
}

/** One frame: the maps it names on itself, its linked trees, and the maps among its elements. */
function splitFrame(scan: MapScan, frame: unknown, index: number): unknown {
  if (!isRecord(frame)) return frame;
  const own = namedMaps(frame);
  let next = own ? without(frame, own.keys) : frame;
  // A frame's `children` (no mind marker on it) are what it holds: its elements.
  if (!own && next.elements === undefined && Array.isArray(coerceJson(next.children))) {
    next = { ...without(next, ["children"]), elements: coerceJson(next.children) };
  }
  const named = typeof next.name === "string" && next.name.trim() ? next.name.trim() : undefined;
  const id = typeof next.id === "string" && next.id.trim() ? next.id.trim() : undefined;
  const where = `frame "${named ?? index + 1}"`;
  const { items: list, deferred } = linkElements(scan, next.elements, where);
  const firstMap = own?.items[0] ?? list?.find(isMindMapInput);
  const name = named ?? (firstMap ? parseMindMapInput(firstMap).tree?.text : undefined);
  const ref = id ?? name;
  if (own) {
    scan.maps.push(...own.items.map((item) => ({ ...item, op: "add", frame: ref ?? "board" })));
  }
  deferItems(scan, deferred, where, ref);
  const elements = pullMaps(scan, list, ref, where);
  return { ...next, ...(name ? { name } : {}), ...(elements ? { elements } : {}) };
}

/** Connectors that name a linked item: the map's own links are already drawn; the rest connect once the maps exist. */
function routeLinkedConnectors(scan: MapScan, connectors: unknown[]): unknown[] {
  const { linkedIds, treeEdges, later } = scan;
  return connectors.filter((connector) => {
    if (!isRecord(connector)) return true;
    const from = endRef(connector.from);
    const to = endRef(connector.to);
    if (!(from && linkedIds.has(from)) && !(to && linkedIds.has(to))) return true;
    const backward = treeEdges.has(`${to}\u0000${from}`);
    const isLink = backward || treeEdges.has(`${from}\u0000${to}`);
    if (isLink && connector.label === undefined && connector.labels === undefined) return false;
    later.push({
      op: { ...connector, ...(backward ? { from: to, to: from } : {}), op: "connect" },
      label: `connector ${from ?? "?"} → ${to ?? "?"}`
    });
    return false;
  });
}

/**
 * Pull every mind map out of a full board input: `{mindmap}` items, maps a
 * frame or the board names on itself, and trees linked by `parent` /
 * `children` ids (`linkListTrees`). The rest merges as usual; the maps come
 * back as `add` ops applied after it, then the linked items whose parent is
 * elsewhere and the connectors that name a linked item (their ends exist
 * only once the maps do). A plain text beside a map that repeats a branch's
 * words is that node sent twice, not a second copy. A frame that holds a map
 * and has no name is named after the map's topic, so the op can find it.
 */
export function splitMindMapInput(raw: Raw): MindMapSplit {
  // Stringified lists come back parsed in `rest` whether or not a map is in them.
  const input = coerceWhiteboardInput(raw);
  const scan: MapScan = {
    maps: [],
    later: [],
    notes: [],
    linkedIds: new Set<string>(),
    treeEdges: new Set<string>()
  };
  let rest: Raw = { ...input };
  const boardMaps = namedMaps(input);
  if (boardMaps) {
    rest = without(rest, boardMaps.keys);
    scan.maps.push(...boardMaps.items.map((item) => ({ ...item, op: "add", frame: "board" })));
  }
  if (input.elements !== undefined) {
    const { items, deferred } = linkElements(scan, input.elements, "board elements");
    deferItems(scan, deferred, "board elements", undefined);
    const free = pullMaps(scan, items, undefined, "board elements");
    if (free) rest.elements = free;
  }
  const frames = coerceJson(input.frames);
  if (Array.isArray(frames)) {
    rest.frames = (frames as unknown[]).map((frame, index) => splitFrame(scan, frame, index));
  }
  if (scan.linkedIds.size > 0 && Array.isArray(rest.connectors)) {
    rest.connectors = routeLinkedConnectors(scan, rest.connectors);
  }
  const { maps, later, notes } = scan;
  return {
    rest,
    ops: [...maps, ...later.map((entry) => entry.op)],
    labels: [
      ...maps.map((_, index) => `mindmap ${index + 1}`),
      ...later.map((entry) => entry.label)
    ],
    notes
  };
}

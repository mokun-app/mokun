/**
 * A mind map from the model's input onto a board: the tree read by
 * `whiteboard-mindmap-read.ts` expands into the same mind nodes and links the
 * editor makes, sized and laid out by `whiteboard-mindmap.ts`, through the
 * ordinary edit session. `splitMindMapInput` pulls every map — shorthand
 * items, maps named on a frame or the board, trees linked by `parent` /
 * `children` ids — out of a full board input as `add` ops.
 */

import { isRecord } from "../utils/unknown-record.js";
import type { WhiteboardEditSession } from "./whiteboard-edit.js";
import { elementBounds, type Point } from "./whiteboard-geometry.js";
import {
  layoutMindMap,
  MIND_BRANCH_COLORS,
  MIND_ROOT_INK,
  mindBranchColor,
  mindChildLinks,
  mindDepth,
  mindLinkLook,
  mindLinkSides,
  mindNodeLook,
  mindNodeSide,
  mindNodeSize,
  mindParent,
  mindRoot,
  nextBranchColor,
  nextBranchSide
} from "./whiteboard-mindmap.js";
import { layoutMindTree, type MindLayoutNode } from "./whiteboard-mindmap-tree-layout.js";
import {
  childEntries,
  isMindMapInput,
  linkListTrees,
  MIND_KEYS,
  MIND_MAX_DEPTH,
  MIND_MAX_NODES,
  mindKindKeys,
  nodeWords,
  parseMindMapInput,
  treeWords,
  type MindTree
} from "./whiteboard-mindmap-read.js";
import {
  boardOwner,
  findOwnedElement,
  isBoardOwner,
  ownedElements,
  type ElementOwner
} from "./whiteboard-owners.js";
import { coerceWhiteboardInput, parseJsonText } from "./whiteboard-input-coerce.js";
import { namedElementKind } from "./whiteboard-shorthand.js";
import { WHITEBOARD_MIND_MAP_FORM } from "./whiteboard-element-forms.js";
import { flowSlot, growFrameToContent } from "./whiteboard-flow-layout.js";
import { elementWords } from "./whiteboard-spec-elements.js";
import { cutNotes, mindNodeCuts } from "./whiteboard-field-cuts.js";
import type { WhiteboardElement, WhiteboardSpec } from "./whiteboard-spec-types.js";

type Raw = Record<string, unknown>;

/** Local models JSON-stringify arrays and objects: accept both forms. */
const coerceJson = (value: unknown): unknown => parseJsonText(value);

/**
 * Add a whole mind map from the model's shorthand into `owner`: nodes sized
 * to their text, laid out around the root, linked by branch-colored curves.
 * `x`/`y` place the map's top-left (owner coordinates); without them it
 * flows under a frame's content, or below everything on the board.
 */
export function addMindMap(
  session: WhiteboardEditSession,
  owner: ElementOwner,
  raw: Raw,
  label = "mindmap"
): string | undefined {
  const { tree, cut, unread, long } = parseMindMapInput(raw);
  if (!tree) {
    session.errors.push(`${label}: a mind map needs a root text — ${WHITEBOARD_MIND_MAP_FORM}`);
    return undefined;
  }
  if (cut > 0)
    session.dropped.push(
      `${label}: ${cut} mind-map node(s) over the ${MIND_MAX_NODES}-node / depth-${MIND_MAX_DEPTH} cap`
    );
  if (unread > 0) {
    session.dropped.push(
      `${label}: ${unread} mind-map item(s) had no words, so they are not on the map — a node is "Words" or {text:"Words", children:[…]}`
    );
  }
  session.dropped.push(...cutNotes(label, long.flatMap(mindNodeCuts)));
  // The topic is already a node of a map on the board: the input extends it, never a twin map.
  const existing = findMindNode(session.spec, tree.text);
  if (existing) return extendMindMap(session, existing, tree);

  const texts = new Map<string, { text: string; id?: string; depth: number; color: string }>();
  let counter = 0;
  const build = (node: MindTree, depth: number, color: string): MindLayoutNode => {
    const key = `n${counter++}`;
    texts.set(key, { text: node.text, ...(node.id ? { id: node.id } : {}), depth, color });
    return {
      id: key,
      ...mindNodeSize(node.text, depth),
      children: node.children.map((child, index) =>
        build(
          child,
          depth + 1,
          depth === 0 ? MIND_BRANCH_COLORS[index % MIND_BRANCH_COLORS.length]! : color
        )
      )
    };
  };
  const layoutTree = build(tree, 0, MIND_ROOT_INK);
  const placements = layoutMindTree(layoutTree, { x: 0, y: 0 });
  const rects = [...placements.values()];
  const minX = Math.min(...rects.map((rect) => rect.x));
  const minY = Math.min(...rects.map((rect) => rect.y));
  const maxX = Math.max(...rects.map((rect) => rect.x + rect.width));
  const maxY = Math.max(...rects.map((rect) => rect.y + rect.height));
  const origin = mapOrigin(session.spec, owner, raw, { width: maxX - minX, height: maxY - minY });

  const ids = new Map<string, string>();
  const add = (node: MindLayoutNode): void => {
    const placement = placements.get(node.id)!;
    const info = texts.get(node.id)!;
    const id = claimNodeId(session, info.id, info.text);
    const element = session.addElement(owner, {
      ...(id ? { id } : {}),
      kind: "shape",
      shape: "roundRect",
      mind: true,
      radius: 120,
      ...mindNodeLook(info.depth, info.color),
      content: info.text,
      box: {
        x: Math.round(origin.x + placement.x - minX),
        y: Math.round(origin.y + placement.y - minY),
        width: placement.width,
        height: placement.height
      }
    });
    if (element) ids.set(node.id, element.id);
    for (const child of node.children) add(child);
  };
  add(layoutTree);
  const link = (node: MindLayoutNode): void => {
    for (const child of node.children) {
      const from = ids.get(node.id);
      const to = ids.get(child.id);
      const info = texts.get(child.id)!;
      if (from && to)
        session.connect({
          from,
          to,
          ...mindLinkLook(info.depth, info.color),
          ...mindLinkSides(placements.get(child.id)?.side)
        });
      link(child);
    }
  };
  link(layoutTree);
  if (!isBoardOwner(owner)) growFrameToContent(owner);
  return ids.get(layoutTree.id);
}

/**
 * The id a new node takes: the one the model gave it, when free. An item
 * holding that id with the same words is that item re-sent as a map node —
 * it gives way, so a re-send converts instead of duplicating. Anything else
 * keeps its id, and the node gets a readable one.
 */
function claimNodeId(
  session: WhiteboardEditSession,
  wanted: string | undefined,
  text: string
): string | undefined {
  if (!wanted) return undefined;
  const found = session.findElement(wanted);
  if (!found) return wanted;
  const element: WhiteboardElement = found.owner.elements[found.index]!;
  if (
    (element.kind === "shape" && element.mind) ||
    looseWords(elementWords(element)) !== looseWords(text)
  )
    return undefined;
  session.removeElementAt(found.owner, found.index);
  return wanted;
}

function looseWords(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

/** A mind node whose words are `text` — a root first, else the shallowest node. */
function findMindNode(spec: WhiteboardSpec, text: string): string | undefined {
  const words = looseWords(text);
  const nodes = ownedElements(spec)
    .map(({ element }) => element)
    .filter(
      (element) =>
        element.kind === "shape" &&
        element.mind === true &&
        looseWords(elementWords(element)) === words
    )
    .map((element) => element.id);
  return nodes.sort((a, b) => mindDepth(spec, a) - mindDepth(spec, b))[0];
}

/**
 * Merge `tree` under the existing node `nodeId`: children are matched by
 * their words, missing ones are added and linked in their branch's color,
 * nothing is removed; then the whole map is laid out again (as the editor
 * does after Tab). Re-sending a map — or `{mindmap: "Risks", children:
 * ["New"]}` naming one branch — is an edit of THAT map.
 */
function extendMindMap(session: WhiteboardEditSession, nodeId: string, tree: MindTree): string {
  const addChildren = (parentId: string, node: MindTree): void => {
    for (const child of node.children) {
      const words = looseWords(child.text);
      const known = mindChildLinks(session.spec, parentId)
        .map((link) => link.to!)
        .find((id) => {
          const found = findOwnedElement(session.spec, id);
          return found !== undefined && looseWords(elementWords(found.element)) === words;
        });
      const childId = known ?? addMindChild(session, parentId, child.text, child.id);
      if (childId) addChildren(childId, child);
    }
  };
  addChildren(nodeId, tree);
  const rootId = mindRoot(session.spec, nodeId);
  const next = layoutMindMap(session.spec, rootId);
  session.spec.frames = next.frames;
  if (next.elements) session.spec.elements = next.elements;
  else delete session.spec.elements;
  if (next.connectors) session.spec.connectors = next.connectors;
  const owner = findOwnedElement(session.spec, rootId)?.owner;
  if (owner) session.fitOwner(owner);
  return nodeId;
}

/** One new node under `parentId`, beside it on its side, linked in its branch color (layout places it next). */
function addMindChild(
  session: WhiteboardEditSession,
  parentId: string,
  text: string,
  wantedId?: string
): string | undefined {
  const parent = findOwnedElement(session.spec, parentId);
  if (!parent || parent.element.kind === "stroke") return undefined;
  const depth = mindDepth(session.spec, parentId) + 1;
  const isRoot = mindParent(session.spec, parentId) === undefined;
  const color = isRoot
    ? nextBranchColor(session.spec, parentId)
    : mindBranchColor(session.spec, parentId);
  const side = isRoot
    ? nextBranchSide(session.spec, parentId)
    : mindNodeSide(session.spec, parentId);
  const size = mindNodeSize(text, depth);
  const box = parent.element.box;
  const id = claimNodeId(session, wantedId, text);
  const element = session.addElement(parent.owner, {
    ...(id ? { id } : {}),
    kind: "shape",
    shape: "roundRect",
    mind: true,
    radius: 120,
    ...mindNodeLook(depth, color),
    content: text,
    box: {
      x: side === "left" ? box.x - 60 - size.width : box.x + box.width + 60,
      y: box.y,
      ...size
    }
  });
  if (!element) return undefined;
  session.connect({
    from: parentId,
    to: element.id,
    ...mindLinkLook(depth, color),
    ...mindLinkSides(side)
  });
  return element.id;
}

/** Top-left of a new map in owner coordinates. */
function mapOrigin(
  spec: WhiteboardSpec,
  owner: ElementOwner,
  raw: Raw,
  size: { width: number; height: number }
): Point {
  const x = typeof raw.x === "number" && Number.isFinite(raw.x) ? raw.x : undefined;
  const y = typeof raw.y === "number" && Number.isFinite(raw.y) ? raw.y : undefined;
  if (x !== undefined && y !== undefined) return { x, y };
  if (!isBoardOwner(owner)) {
    const slot = flowSlot(owner.elements, owner.box.width, size);
    return { x: x ?? slot.x, y: y ?? slot.y };
  }
  // A free map goes below everything already on the board.
  const board = boardOwner(spec);
  const bottoms = [
    ...spec.frames.map((frame) => frame.box.y + frame.box.height),
    ...board.elements.map((element) => {
      const rect = elementBounds(board, element);
      return rect.y + rect.height;
    })
  ];
  const floor = bottoms.length > 0 ? Math.max(...bottoms) + 80 : 40;
  return { x: x ?? 40, y: y ?? floor };
}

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

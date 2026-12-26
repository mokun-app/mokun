/**
 * Operations on the structured kinds and board-wide extras: table cells,
 * rows, and columns; task-card fields; emoji reactions; and Miro-style mind
 * maps (Tab = child, Enter = sibling, the branch lays itself out). Mind-map
 * parent links are ordinary connectors between mind nodes — no second
 * relation to keep in sync. Pure `spec → spec`, re-normalized.
 */

import { elementBoardRect, type Rect } from "../whiteboard/whiteboard-geometry.js";
import { findOwnedElement, type ElementOwner } from "../whiteboard/whiteboard-owners.js";
import {
  fitMindNode,
  layoutMindMap,
  mindBranchColor,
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
} from "../whiteboard/whiteboard-mindmap.js";
import { type MindSide } from "../whiteboard/whiteboard-mindmap-tree-layout.js";
import type {
  WhiteboardConnector,
  WhiteboardElement,
  WhiteboardSpec
} from "../whiteboard/whiteboard-spec-types.js";
import { editorSession, finalize, ownerAt } from "./commands.js";
import { uid } from "./dom.js";
import type { Point } from "./hit-test.js";

// MARK: tables

type Table = Extract<WhiteboardElement, { kind: "table" }>;

function patchTable(
  input: WhiteboardSpec,
  id: string,
  patch: (table: Table, owner: ElementOwner) => void
): WhiteboardSpec {
  const spec = structuredClone(input);
  const found = findOwnedElement(spec, id);
  if (!found || found.element.kind !== "table" || found.element.locked) return input;
  patch(found.element, found.owner);
  return finalize(spec);
}

export function setCell(
  input: WhiteboardSpec,
  id: string,
  row: number,
  col: number,
  text: string
): WhiteboardSpec {
  return patchTable(input, id, (table) => {
    if (table.rows[row]?.[col] === undefined || table.rows[row][col] === text) return;
    table.rows[row][col] = text;
  });
}

/** Add a row after `after` (default: at the end); the table grows by one row height. */
export function addTableRow(input: WhiteboardSpec, id: string, after?: number): WhiteboardSpec {
  return patchTable(input, id, (table) => {
    const height = table.box.height / table.rows.length;
    const at = after === undefined ? table.rows.length : after + 1;
    table.rows.splice(
      at,
      0,
      table.rows[0]!.map(() => "")
    );
    table.box = { ...table.box, height: table.box.height + height };
  });
}

export function addTableColumn(input: WhiteboardSpec, id: string, after?: number): WhiteboardSpec {
  return patchTable(input, id, (table) => {
    const width = table.box.width / (table.rows[0]?.length ?? 1);
    const at = after === undefined ? (table.rows[0]?.length ?? 0) : after + 1;
    for (const row of table.rows) row.splice(at, 0, "");
    table.box = { ...table.box, width: table.box.width + width };
  });
}

export function removeTableRow(input: WhiteboardSpec, id: string, index?: number): WhiteboardSpec {
  return patchTable(input, id, (table) => {
    if (table.rows.length <= 1) return;
    const height = table.box.height / table.rows.length;
    table.rows.splice(index ?? table.rows.length - 1, 1);
    table.box = { ...table.box, height: Math.max(24, table.box.height - height) };
  });
}

export function removeTableColumn(
  input: WhiteboardSpec,
  id: string,
  index?: number
): WhiteboardSpec {
  return patchTable(input, id, (table) => {
    const cols = table.rows[0]?.length ?? 1;
    if (cols <= 1) return;
    const width = table.box.width / cols;
    for (const row of table.rows) row.splice(index ?? cols - 1, 1);
    table.box = { ...table.box, width: Math.max(48, table.box.width - width) };
  });
}

export function toggleTableHeader(input: WhiteboardSpec, id: string): WhiteboardSpec {
  return patchTable(input, id, (table) => {
    if (table.header) delete table.header;
    else table.header = true;
  });
}

/** Cell under a board point of a table (for double-click editing). */
export function cellAt(
  spec: WhiteboardSpec,
  id: string,
  point: Point
): { row: number; col: number } | undefined {
  const found = findOwnedElement(spec, id);
  if (!found || found.element.kind !== "table") return undefined;
  const rect = elementBoardRect(found.owner, found.element);
  const rows = found.element.rows.length;
  const cols = found.element.rows[0]?.length ?? 1;
  const row = Math.floor(((point.y - rect.y) / rect.height) * rows);
  const col = Math.floor(((point.x - rect.x) / rect.width) * cols);
  return row >= 0 && row < rows && col >= 0 && col < cols ? { row, col } : undefined;
}

/** Board rect of one cell. */
export function cellRect(
  spec: WhiteboardSpec,
  id: string,
  row: number,
  col: number
): Rect | undefined {
  const found = findOwnedElement(spec, id);
  if (!found || found.element.kind !== "table") return undefined;
  const rect = elementBoardRect(found.owner, found.element);
  const width = rect.width / (found.element.rows[0]?.length ?? 1);
  const height = rect.height / found.element.rows.length;
  return { x: rect.x + col * width, y: rect.y + row * height, width, height };
}

// MARK: cards

export interface CardPatch {
  title?: string;
  text?: string;
  assignee?: string;
  due?: string;
  color?: string;
}

/** Card fields; an empty string clears an optional field. */
export function patchCard(input: WhiteboardSpec, id: string, patch: CardPatch): WhiteboardSpec {
  const spec = structuredClone(input);
  const found = findOwnedElement(spec, id);
  if (!found || found.element.kind !== "card" || found.element.locked) return input;
  const card = found.element;
  if (patch.title !== undefined) card.title = patch.title;
  if (patch.color) card.color = patch.color;
  for (const key of ["text", "assignee", "due"] as const) {
    const value = patch[key];
    if (value === undefined) continue;
    if (value.trim()) card[key] = value.trim();
    else delete card[key];
  }
  return finalize(spec);
}

// MARK: reactions

/** Add (or with -1, take back) an emoji reaction on each item. */
export function react(
  input: WhiteboardSpec,
  ids: ReadonlyArray<string>,
  emoji: string,
  delta: 1 | -1
): WhiteboardSpec {
  const reactions = structuredClone(input.reactions ?? {});
  for (const id of ids) {
    const tallies = reactions[id] ?? {};
    const next = Math.max(0, Math.min(99, (tallies[emoji] ?? 0) + delta));
    if (next === 0) delete tallies[emoji];
    else tallies[emoji] = next;
    if (Object.keys(tallies).length === 0) delete reactions[id];
    else reactions[id] = tallies;
  }
  return finalize({ ...input, reactions });
}

// MARK: mind maps (tree walk, look, and layout: whiteboard/whiteboard-mindmap.ts)

export { mindParent, mindSubtree } from "../whiteboard/whiteboard-mindmap.js";

function isMindNode(spec: WhiteboardSpec, id: string): boolean {
  const element = findOwnedElement(spec, id)?.element;
  return element?.kind === "shape" && element.mind === true;
}

function mindNode(
  id: string,
  at: Point,
  depth: number,
  color: string,
  owner: ElementOwner
): Record<string, unknown> {
  const size = mindNodeSize("", depth);
  return {
    id,
    kind: "shape",
    shape: "roundRect",
    mind: true,
    radius: 120,
    ...mindNodeLook(depth, color),
    content: "",
    x: at.x - size.width / 2 - owner.box.x,
    y: at.y - size.height / 2 - owner.box.y,
    w: size.width,
    h: size.height
  };
}

/** A new mind map: one root node centered on `at`. */
export function addMindRoot(
  input: WhiteboardSpec,
  at: Point
): { spec: WhiteboardSpec; id: string } {
  const session = editorSession(input);
  const owner = ownerAt(session.spec, at);
  const id = uid("el");
  session.addElement(owner, mindNode(id, at, 0, "", owner));
  return { spec: finalize(session.spec), id };
}

export interface MindChildOptions {
  /** First-level branches: which side of the root (default: the lighter one). */
  side?: MindSide;
  /** Sibling order: the new link goes right after (or before) this child's link. */
  next?: { to: string; before: boolean };
}

/** Tab: a child of `parentId` on its outward side, linked by a branch-colored curve, map re-laid out. */
export function addMindChild(
  input: WhiteboardSpec,
  parentId: string,
  options: MindChildOptions = {}
): { spec: WhiteboardSpec; id: string | undefined } {
  const found = findOwnedElement(input, parentId);
  if (!found || found.element.kind === "stroke") return { spec: input, id: undefined };
  const parentRect = elementBoardRect(found.owner, found.element);
  const session = editorSession(input);
  if (found.element.kind === "shape" && !found.element.mind) {
    const own = session.findElement(parentId);
    const element = own?.owner.elements[own.index];
    if (element?.kind === "shape") element.mind = true;
  }
  const isRoot = mindParent(input, parentId) === undefined;
  const depth = mindDepth(input, parentId) + 1;
  const color = isRoot ? nextBranchColor(input, parentId) : mindBranchColor(input, parentId);
  const side = isRoot
    ? (options.side ?? nextBranchSide(input, parentId))
    : mindNodeSide(input, parentId);
  const size = mindNodeSize("", depth);
  const gap = 64 + size.width / 2;
  const at = {
    x: side === "right" ? parentRect.x + parentRect.width + gap : parentRect.x - gap,
    y: parentRect.y + parentRect.height / 2
  };
  const owner = ownerAt(session.spec, at);
  const id = uid("el");
  session.addElement(owner, mindNode(id, at, depth, color, owner));
  const connectors = [...(session.spec.connectors ?? [])];
  const link = {
    id: uid("cn"),
    from: parentId,
    to: id,
    ...mindLinkLook(depth, color),
    ...mindLinkSides(side)
  } as WhiteboardConnector;
  const anchor = options.next
    ? connectors.findIndex((item) => item.from === parentId && item.to === options.next!.to)
    : -1;
  if (anchor >= 0) connectors.splice(options.next!.before ? anchor : anchor + 1, 0, link);
  else connectors.push(link);
  const spec = finalize({ ...session.spec, connectors });
  return { spec: layoutMindMap(spec, mindRoot(spec, id)), id };
}

/** Enter: a sibling right after `id`, on its side (on a root: a child). */
export function addMindSibling(
  input: WhiteboardSpec,
  id: string,
  placement: "after" | "before" = "after"
): { spec: WhiteboardSpec; id: string | undefined } {
  const parent = mindParent(input, id);
  if (!parent) return addMindChild(input, id);
  const side = mindNodeSide(input, id);
  // First-level branches on the left read bottom → top (clockwise): "below" is earlier in the list.
  const reversed = mindParent(input, parent) === undefined && side === "left";
  return addMindChild(input, parent, {
    side,
    next: { to: id, before: (placement === "after") === reversed }
  });
}

/**
 * Side-dot click on a mind node (Miro's "+"): outward = a child, the other
 * horizontal side or top/bottom = a sibling above/below; on the root any
 * side adds a branch there (top/bottom: the lighter side).
 */
export function mindQuickAdd(
  input: WhiteboardSpec,
  id: string,
  dot: "top" | "right" | "bottom" | "left"
): { spec: WhiteboardSpec; id: string | undefined } {
  if (!isMindNode(input, id)) return { spec: input, id: undefined };
  const isRoot = mindParent(input, id) === undefined;
  if (isRoot)
    return addMindChild(input, id, dot === "left" || dot === "right" ? { side: dot } : {});
  if (dot === mindNodeSide(input, id)) return addMindChild(input, id);
  return addMindSibling(input, id, dot === "top" ? "before" : "after");
}

/** After typing into a mind node: fit it to its text and re-lay out its map. */
export function fitMindText(input: WhiteboardSpec, id: string): WhiteboardSpec {
  return isMindNode(input, id) ? fitMindNode(input, id) : input;
}

/** Deleting nodes closes the gap: every map that lost a node is laid out again. */
export function relayoutMindMaps(
  before: WhiteboardSpec,
  after: WhiteboardSpec,
  removed: string[]
): WhiteboardSpec {
  const roots = new Set<string>();
  for (const id of removed) {
    const parent = mindParent(before, id);
    if (parent && findOwnedElement(after, parent)) roots.add(mindRoot(after, parent));
  }
  let spec = after;
  for (const root of roots) spec = layoutMindMap(spec, root);
  return spec;
}

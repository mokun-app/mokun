/**
 * Mind maps — the one owner for both authors. A mind map is ordinary shapes
 * with `mind: true` linked parent → child by ordinary connectors (no second
 * relation to keep in sync). This module owns:
 * - the tree walk over those links (`mindParent`, `mindRoot`, `mindSubtree`);
 * - the look (dark root pill, tinted first-level branches, outlined leaves,
 *   one color per branch) and text-fitted node sizes;
 * - the balanced two-sided layout (Miro: branches clockwise from the top
 *   right), used by the editor after every Tab/Enter and by the model's
 *   `{mindmap: "Topic", children: […]}` shorthand
 *   (`whiteboard-mindmap-input.ts`), which expands into nodes and links
 *   already laid out.
 * Browser-safe: the editor bundle imports it.
 */

import { elementBoardRect, type Point, type Rect } from "./whiteboard-geometry.js";
import { findOwnedElement } from "./whiteboard-owners.js";
import { contentText, estimateTextHeight } from "./whiteboard-shorthand.js";
import { normalizeWhiteboardSpec } from "./whiteboard-spec.js";
import type {
  WhiteboardConnector,
  WhiteboardConnectorSide,
  WhiteboardSpec
} from "./whiteboard-spec-types.js";

export type MindSide = "left" | "right";

export const MIND_BRANCH_COLORS = [
  "#2f6fde",
  "#e0501a",
  "#2e9d57",
  "#6d4dd3",
  "#d63d87",
  "#e39a12",
  "#16939a"
];
export const MIND_ROOT_INK = "#2b2622";
/**
 * Horizontal gap parent → child: wider off the root so first-level branches read as spokes.
 * @provenance design
 */
const ROOT_GAP = 84;
const BRANCH_GAP = 56; // @provenance design
/**
 * Vertical gap between sibling subtrees: first-level branches get more air.
 * @provenance design
 */
const ROOT_BAND_GAP = 30;
const BRANCH_BAND_GAP = 14; // @provenance design

type Raw = Record<string, unknown>;

// MARK: tree over the links

function isMind(spec: WhiteboardSpec, id: string): boolean {
  const element = findOwnedElement(spec, id)?.element;
  return element?.kind === "shape" && element.mind === true;
}

/** Child links of a mind node: connectors from it to other mind nodes, in list order. */
export function mindChildLinks(spec: WhiteboardSpec, id: string): WhiteboardConnector[] {
  return (spec.connectors ?? []).filter(
    (connector) => connector.from === id && connector.to !== undefined && isMind(spec, connector.to)
  );
}

export function mindParent(spec: WhiteboardSpec, id: string): string | undefined {
  return (spec.connectors ?? []).find(
    (connector) =>
      connector.to === id && connector.from !== undefined && isMind(spec, connector.from)
  )?.from;
}

export function mindRoot(spec: WhiteboardSpec, id: string): string {
  let current = id;
  const seen = new Set([id]);
  for (
    let parent = mindParent(spec, current);
    parent && !seen.has(parent);
    parent = mindParent(spec, current)
  ) {
    seen.add(parent);
    current = parent;
  }
  return current;
}

/** Every descendant of a mind node (not the node itself). */
export function mindSubtree(spec: WhiteboardSpec, id: string): string[] {
  const out: string[] = [];
  const queue = [id];
  const seen = new Set([id]);
  while (queue.length > 0) {
    for (const link of mindChildLinks(spec, queue.shift()!)) {
      const child = link.to!;
      if (seen.has(child)) continue;
      seen.add(child);
      out.push(child);
      queue.push(child);
    }
  }
  return out;
}

/** Links from the root to `id` (0 = root). */
export function mindDepth(spec: WhiteboardSpec, id: string): number {
  let depth = 0;
  const seen = new Set([id]);
  for (
    let parent = mindParent(spec, id);
    parent && !seen.has(parent);
    parent = mindParent(spec, parent)
  ) {
    seen.add(parent);
    depth += 1;
  }
  return depth;
}

/** The first-level node whose branch holds `id` (undefined for the root). */
function branchHead(spec: WhiteboardSpec, id: string): string | undefined {
  const root = mindRoot(spec, id);
  if (id === root) return undefined;
  let node = id;
  for (
    let parent = mindParent(spec, node);
    parent && parent !== root;
    parent = mindParent(spec, node)
  )
    node = parent;
  return node;
}

/** Color of `id`'s branch (the root's own ink for the root). */
export function mindBranchColor(spec: WhiteboardSpec, id: string): string {
  const head = branchHead(spec, id);
  if (!head) return MIND_ROOT_INK;
  const index = mindChildLinks(spec, mindRoot(spec, id)).findIndex((link) => link.to === head);
  return MIND_BRANCH_COLORS[Math.max(0, index) % MIND_BRANCH_COLORS.length]!;
}

/** Color for the next first-level branch of `rootId`. */
export function nextBranchColor(spec: WhiteboardSpec, rootId: string): string {
  return MIND_BRANCH_COLORS[mindChildLinks(spec, rootId).length % MIND_BRANCH_COLORS.length]!;
}

// MARK: look + size

/** `color` mixed toward white: first-level nodes wear a pale tint of their branch. */
function tint(color: string, amount: number): string {
  const value = Number.parseInt(color.slice(1), 16);
  const channel = (shift: number): string => {
    const c = (value >> shift) & 255;
    return Math.round(c + (255 - c) * amount)
      .toString(16)
      .padStart(2, "0");
  };
  return `#${channel(16)}${channel(8)}${channel(0)}`;
}

/** Shape fields of a mind node at `depth` in `color` (its branch). */
export function mindNodeLook(depth: number, color: string): Raw {
  if (depth === 0) {
    return {
      fill: MIND_ROOT_INK,
      stroke: MIND_ROOT_INK,
      strokeWidth: 2,
      textColor: "#ffffff",
      fontSize: 20
    };
  }
  if (depth === 1)
    return {
      fill: tint(color, 0.86),
      stroke: color,
      strokeWidth: 2,
      textColor: "#1f1a16",
      fontSize: 16
    };
  return { fill: "#ffffff", stroke: color, strokeWidth: 1.5, textColor: "#2b2622", fontSize: 14 };
}

/** Link fields from a node at `depth - 1` to one at `depth`. */
export function mindLinkLook(depth: number, color: string): Raw {
  return { color, style: "line", width: depth <= 1 ? 3 : 2 };
}

const SIZE_RULES = [
  { font: 20, padX: 28, padY: 16, minW: 180, maxW: 340, minH: 64 },
  { font: 16, padX: 20, padY: 12, minW: 120, maxW: 260, minH: 46 },
  { font: 14, padX: 16, padY: 10, minW: 96, maxW: 240, minH: 38 }
] as const;

/** Box size that holds `text` on one line where it fits, wrapping past the level's max width. */
export function mindNodeSize(text: string, depth: number): { width: number; height: number } {
  const rule = SIZE_RULES[Math.min(depth, 2)]!;
  const longest = (text || " ").split("\n").reduce((max, line) => Math.max(max, line.length), 0);
  const width = Math.round(
    Math.max(rule.minW, Math.min(rule.maxW, longest * rule.font * 0.56 + rule.padX * 2))
  );
  const textHeight = estimateTextHeight(text, rule.font, width - rule.padX * 2, 1.25) - 8;
  return { width, height: Math.round(Math.max(rule.minH, textHeight + rule.padY * 2)) };
}

// MARK: layout

export interface MindLayoutNode {
  id: string;
  width: number;
  height: number;
  /** First-level nodes: keep this side (the editor passes where a branch already is). */
  side?: MindSide;
  children: MindLayoutNode[];
}

export interface MindPlacement extends Rect {
  side: MindSide | undefined;
}

/**
 * Balanced two-sided tidy tree around the root centered on `center`: each
 * subtree gets a band as tall as its own children stack, children centered
 * on their parent. First-level branches without a side fill the right
 * (top → bottom) until it holds half the height, the rest go left, read
 * bottom → top — so the whole map reads clockwise.
 */
export function layoutMindTree(root: MindLayoutNode, center: Point): Map<string, MindPlacement> {
  const bands = new Map<string, number>();
  const measure = (node: MindLayoutNode, depth: number): number => {
    const gap = depth === 0 ? ROOT_BAND_GAP : BRANCH_BAND_GAP;
    const stacked =
      node.children.reduce((sum, child) => sum + measure(child, depth + 1), 0) +
      gap * Math.max(0, node.children.length - 1);
    const band = Math.max(node.height, stacked);
    bands.set(node.id, band);
    return band;
  };
  measure(root, 0);

  const right: MindLayoutNode[] = [];
  const left: MindLayoutNode[] = [];
  const band = (node: MindLayoutNode): number => bands.get(node.id) ?? node.height;
  const hinted = root.children.some((child) => child.side);
  if (hinted) {
    for (const child of root.children) {
      if (child.side === "left") left.push(child);
      else if (child.side === "right") right.push(child);
      else (sideHeight(right, band) <= sideHeight(left, band) ? right : left).push(child);
    }
  } else {
    const total = root.children.reduce((sum, child) => sum + band(child), 0);
    let filled = 0;
    for (const child of root.children) {
      // Keep one branch on the right even when it alone outweighs the rest.
      if (
        right.length === 0 ||
        (root.children.length > 1 && filled + band(child) / 2 <= total / 2)
      ) {
        right.push(child);
        filled += band(child);
      } else left.push(child);
    }
  }

  const placements = new Map<string, MindPlacement>();
  const rootRect: Rect = {
    x: center.x - root.width / 2,
    y: center.y - root.height / 2,
    width: root.width,
    height: root.height
  };
  placements.set(root.id, { ...rootRect, side: undefined });
  const place = (parent: Rect, children: MindLayoutNode[], side: MindSide, depth: number): void => {
    const gap = depth === 1 ? ROOT_BAND_GAP : BRANCH_BAND_GAP;
    const across = depth === 1 ? ROOT_GAP : BRANCH_GAP;
    const total =
      children.reduce((sum, child) => sum + band(child), 0) +
      gap * Math.max(0, children.length - 1);
    let y = parent.y + parent.height / 2 - total / 2;
    for (const child of children) {
      const own = band(child);
      const x =
        side === "right" ? parent.x + parent.width + across : parent.x - across - child.width;
      const rect: Rect = {
        x,
        y: y + own / 2 - child.height / 2,
        width: child.width,
        height: child.height
      };
      placements.set(child.id, { ...rect, side });
      place(rect, child.children, side, depth + 1);
      y += own + gap;
    }
  };
  place(rootRect, right, "right", 1);
  place(rootRect, [...left].reverse(), "left", 1);
  return placements;
}

function sideHeight(nodes: MindLayoutNode[], band: (node: MindLayoutNode) => number): number {
  return nodes.reduce((sum, node) => sum + band(node), 0);
}

/** Link ends for a node on `side`: it leaves its parent outward and enters the child facing back. */
export function mindLinkSides(side: MindSide | undefined): {
  fromSide: WhiteboardConnectorSide;
  toSide: WhiteboardConnectorSide;
} {
  return side === "left"
    ? { fromSide: "left", toSide: "right" }
    : { fromSide: "right", toSide: "left" };
}

/** Where the new first-level branch of `rootId` goes: the lighter side (right on a tie). */
export function nextBranchSide(spec: WhiteboardSpec, rootId: string): MindSide {
  const rootRect = boardRect(spec, rootId);
  if (!rootRect) return "right";
  const heights = { left: 0, right: 0 };
  for (const link of mindChildLinks(spec, rootId)) {
    const rect = boardRect(spec, link.to!);
    if (!rect) continue;
    const side = rect.x + rect.width / 2 < rootRect.x + rootRect.width / 2 ? "left" : "right";
    heights[side] += subtreeBand(spec, link.to!);
  }
  return heights.right <= heights.left ? "right" : "left";
}

function subtreeBand(spec: WhiteboardSpec, id: string): number {
  const rects = [id, ...mindSubtree(spec, id)]
    .map((item) => boardRect(spec, item))
    .filter((rect): rect is Rect => rect !== undefined);
  if (rects.length === 0) return 0;
  return (
    Math.max(...rects.map((rect) => rect.y + rect.height)) -
    Math.min(...rects.map((rect) => rect.y))
  );
}

function boardRect(spec: WhiteboardSpec, id: string): Rect | undefined {
  const found = findOwnedElement(spec, id);
  return found ? elementBoardRect(found.owner, found.element) : undefined;
}

/**
 * Re-lay out the mind map rooted at `rootId` in place of its current boxes:
 * the root stays, each first-level branch keeps its side, every link leaves
 * its parent on the outward side. Locked nodes keep their box.
 */
export function layoutMindMap(input: WhiteboardSpec, rootId: string): WhiteboardSpec {
  const rootRect = boardRect(input, rootId);
  if (!rootRect) return input;
  const rootCenterX = rootRect.x + rootRect.width / 2;
  const seen = new Set([rootId]);
  const build = (id: string, depth: number): MindLayoutNode => {
    const rect = boardRect(input, id)!;
    const children = mindChildLinks(input, id)
      .map((link) => link.to!)
      .filter((child) => !seen.has(child) && boardRect(input, child) !== undefined);
    for (const child of children) seen.add(child);
    return {
      id,
      width: rect.width,
      height: rect.height,
      ...(depth === 1
        ? { side: rect.x + rect.width / 2 < rootCenterX ? ("left" as const) : ("right" as const) }
        : {}),
      children: children.map((child) => build(child, depth + 1))
    };
  };
  const tree = build(rootId, 0);
  const placements = layoutMindTree(tree, { x: rootCenterX, y: rootRect.y + rootRect.height / 2 });
  const spec = structuredClone(input);
  for (const [id, placement] of placements) {
    if (id === rootId) continue;
    const found = findOwnedElement(spec, id);
    if (!found || found.element.kind === "stroke" || found.element.locked) continue;
    found.element.box = {
      x: Math.round(placement.x - found.owner.box.x),
      y: Math.round(placement.y - found.owner.box.y),
      width: found.element.box.width,
      height: found.element.box.height
    };
  }
  for (const connector of spec.connectors ?? []) {
    const placement =
      connector.to !== undefined && connector.from !== undefined && placements.has(connector.from)
        ? placements.get(connector.to)
        : undefined;
    if (!placement || mindParent(input, connector.to!) !== connector.from) continue;
    Object.assign(connector, mindLinkSides(placement.side));
  }
  return normalizeWhiteboardSpec(spec).spec;
}

/** Resize a mind node to its text (the box grows as the user types), then re-lay out its map. */
export function fitMindNode(input: WhiteboardSpec, id: string): WhiteboardSpec {
  const found = findOwnedElement(input, id);
  if (!found || found.element.kind !== "shape" || !found.element.mind || found.element.locked)
    return input;
  const size = mindNodeSize(contentText(found.element.content ?? ""), mindDepth(input, id));
  const box = found.element.box;
  if (size.width === box.width && size.height === box.height)
    return layoutMindMap(input, mindRoot(input, id));
  const spec = structuredClone(input);
  const own = findOwnedElement(spec, id)!;
  if (own.element.kind === "stroke") return input;
  // The root keeps its center; other nodes keep the edge that faces their parent.
  const side = mindNodeSide(input, id);
  const x =
    mindParent(input, id) === undefined
      ? box.x + box.width / 2 - size.width / 2
      : side === "left"
        ? box.x + box.width - size.width
        : box.x;
  own.element.box = {
    x: Math.round(x),
    y: Math.round(box.y + box.height / 2 - size.height / 2),
    ...size
  };
  return layoutMindMap(normalizeWhiteboardSpec(spec).spec, mindRoot(spec, id));
}

/** Which side of its root a node sits on (its branch's side). */
export function mindNodeSide(spec: WhiteboardSpec, id: string): MindSide {
  const root = boardRect(spec, mindRoot(spec, id));
  const rect = boardRect(spec, id);
  return root && rect && rect.x + rect.width / 2 < root.x + root.width / 2 ? "left" : "right";
}

/**
 * The balanced two-sided tidy tree of a mind map: pure geometry over a tree
 * of sized nodes. Browser-safe.
 */

import type { Point, Rect } from "./whiteboard-geometry.js";

export type MindSide = "left" | "right";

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

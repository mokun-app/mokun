/**
 * Snapping. Default: the moving selection's edges and centers snap to the
 * edges and centers of everything else within a few screen pixels, and the
 * matching lines come back as guides to draw. With the grid on (Miro's
 * "snap to grid"), positions and sizes land on the board's dot grid instead.
 */

import { elementBoardRect, type Rect } from "../whiteboard/whiteboard-geometry.js";
import { isBoardOwner, visibleOwners } from "../whiteboard/whiteboard-owners.js";
import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import { selectionRect, unionRect } from "./hit-test.js";

export interface SnapResult {
  dx: number;
  dy: number;
  guides: Array<{ axis: "x" | "y"; at: number }>;
}

function lines(rect: Rect, axis: "x" | "y"): number[] {
  return axis === "x"
    ? [rect.x, rect.x + rect.width / 2, rect.x + rect.width]
    : [rect.y, rect.y + rect.height / 2, rect.y + rect.height];
}

/**
 * Spacing of the board's dot grid, in board pixels (the viewport draws the same dots).
 * @provenance design
 */
export const GRID_SIZE = 24;

export function snapToGrid(value: number): number {
  return Math.round(value / GRID_SIZE) * GRID_SIZE;
}

export function snapPointToGrid(point: { x: number; y: number }): { x: number; y: number } {
  return { x: snapToGrid(point.x), y: snapToGrid(point.y) };
}

/** A box being resized by `handle`: the edges that handle moves land on the grid. */
export function snapBoxToGrid(box: Rect, handle: string): Rect {
  let { x, y, width, height } = box;
  const right = x + width;
  const bottom = y + height;
  if (handle.includes("w")) x = snapToGrid(x);
  if (handle.includes("n")) y = snapToGrid(y);
  const nextRight = handle.includes("e") ? snapToGrid(right) : right;
  const nextBottom = handle.includes("s") ? snapToGrid(bottom) : bottom;
  width = Math.max(GRID_SIZE, nextRight - x);
  height = Math.max(GRID_SIZE, nextBottom - y);
  return { x, y, width, height };
}

export function snapMove(
  spec: WhiteboardSpec,
  ids: string[],
  dx: number,
  dy: number,
  zoom: number,
  grid = false
): SnapResult {
  const moving = unionRect(
    ids.map((id) => selectionRect(spec, id)).filter((rect): rect is Rect => rect !== undefined)
  );
  if (!moving) return { dx, dy, guides: [] };
  // Grid on: the selection's top-left corner lands on a grid dot.
  if (grid)
    return {
      dx: snapToGrid(moving.x + dx) - moving.x,
      dy: snapToGrid(moving.y + dy) - moving.y,
      guides: []
    };
  const movingFrames = new Set(
    spec.frames.filter((frame) => ids.includes(frame.id)).map((frame) => frame.id)
  );
  const others: Rect[] = [];
  for (const owner of visibleOwners(spec)) {
    if (movingFrames.has(owner.id)) continue;
    if (!isBoardOwner(owner)) others.push(owner.box);
    for (const element of owner.elements) {
      if (ids.includes(element.id) || element.kind === "stroke") continue;
      others.push(elementBoardRect(owner, element));
      if (others.length > 400) break;
    }
  }
  const threshold = 6 / zoom;
  const shifted = { ...moving, x: moving.x + dx, y: moving.y + dy };
  const guides: SnapResult["guides"] = [];
  const snapAxis = (axis: "x" | "y"): number => {
    let best: { delta: number; at: number } | undefined;
    for (const edge of lines(shifted, axis)) {
      for (const other of others) {
        for (const line of lines(other, axis)) {
          const delta = line - edge;
          if (Math.abs(delta) <= threshold && (!best || Math.abs(delta) < Math.abs(best.delta)))
            best = { delta, at: line };
        }
      }
    }
    if (!best) return 0;
    guides.push({ axis, at: best.at });
    return best.delta;
  };
  const snapX = snapAxis("x");
  const snapY = snapAxis("y");
  return { dx: dx + snapX, dy: dy + snapY, guides };
}

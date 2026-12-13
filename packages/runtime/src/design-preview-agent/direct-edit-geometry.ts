/**
 * The geometry of direct manipulation, free of the DOM: where the handles of
 * a selected element sit, which one a point hits, and the value each gesture
 * gives for a pointer movement. `direct-edit.ts` measures the page, asks here
 * and paints the answer.
 */

import type { SpacingSide } from "../design/design-direct-edit.js";

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** A thing drawn over the page; `hit` parts answer pointer presses (the first that contains the point wins). */
export interface Part {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
  shape: "square" | "pill" | "button" | "line" | "ghost" | "badge";
  text?: string;
  hit?: boolean;
}

/** @provenance design */
const HANDLE = 8;
/** Distance of the spacing handles from the box edge, outward (margin) and inward (padding). @provenance design */
const SPACING_OFFSET = 14;
/** @provenance design */
const PILL_LONG = 18;
/** @provenance design */
const PILL_SHORT = 6;
/** Pixels a pointer may be off a part and still hit it. @provenance design */
const HIT_SLOP = 3;
/** A box smaller than this on a side shows no padding handles: they would sit on each other. @provenance design */
const PADDING_MIN_SIDE = 40;
/** Pixels the pointer must travel before a press on the element body becomes a reorder. @provenance design */
export const MOVE_THRESHOLD = 4;

export type SpacingKind = "margin" | "padding";

const centered = (cx: number, cy: number, w: number, h: number) => ({
  x: cx - w / 2,
  y: cy - h / 2,
  w,
  h
});

/** The resize and spacing handles of one element's box, in the order they win a hit. */
export function handleParts(box: Box, options: { resize: boolean }): Part[] {
  const right = box.left + box.width;
  const bottom = box.top + box.height;
  const midX = box.left + box.width / 2;
  const midY = box.top + box.height / 2;
  const parts: Part[] = [];
  if (options.resize) {
    parts.push(
      { id: "resize:se", ...centered(right, bottom, HANDLE + 2, HANDLE + 2), shape: "square" },
      { id: "resize:e", ...centered(right, midY, HANDLE, HANDLE), shape: "square" },
      { id: "resize:s", ...centered(midX, bottom, HANDLE, HANDLE), shape: "square" }
    );
  }
  const pill = (side: SpacingSide, cx: number, cy: number) => {
    const vertical = side === "left" || side === "right";
    return centered(cx, cy, vertical ? PILL_SHORT : PILL_LONG, vertical ? PILL_LONG : PILL_SHORT);
  };
  const at = (kind: SpacingKind, side: SpacingSide): [number, number] => {
    // Margin handles sit outside the box, padding handles inside.
    const d = kind === "margin" ? SPACING_OFFSET : -SPACING_OFFSET;
    if (side === "top") return [midX, box.top - d];
    if (side === "bottom") return [midX, bottom + d];
    if (side === "left") return [box.left - d, midY];
    return [right + d, midY];
  };
  const kinds: SpacingKind[] =
    Math.min(box.width, box.height) >= PADDING_MIN_SIDE ? ["margin", "padding"] : ["margin"];
  for (const kind of kinds) {
    for (const side of ["top", "right", "bottom", "left"] as const) {
      const [cx, cy] = at(kind, side);
      parts.push({ id: `${kind}:${side}`, ...pill(side, cx, cy), shape: "pill" });
    }
  }
  return parts.map((part) => ({ ...part, hit: true }));
}

/** The first hit part at a point. */
export function partAt(parts: readonly Part[], x: number, y: number): Part | null {
  return (
    parts.find(
      (part) =>
        part.hit &&
        x >= part.x - HIT_SLOP &&
        x <= part.x + part.w + HIT_SLOP &&
        y >= part.y - HIT_SLOP &&
        y <= part.y + part.h + HIT_SLOP
    ) ?? null
  );
}

export const insideBox = (box: Box, x: number, y: number): boolean =>
  x >= box.left && x <= box.left + box.width && y >= box.top && y <= box.top + box.height;

/** The box around several boxes. */
export function unionBox(boxes: readonly Box[]): Box | null {
  if (boxes.length === 0) return null;
  const left = Math.min(...boxes.map((box) => box.left));
  const top = Math.min(...boxes.map((box) => box.top));
  const right = Math.max(...boxes.map((box) => box.left + box.width));
  const bottom = Math.max(...boxes.map((box) => box.top + box.height));
  return { left, top, width: right - left, height: bottom - top };
}

/** @provenance design */
const BUTTON = 24;
/** @provenance design */
const BUTTON_GAP = 2;

export const ALIGN_BUTTONS = [
  ["x", "start"],
  ["x", "center"],
  ["x", "end"],
  ["y", "start"],
  ["y", "center"],
  ["y", "end"],
  ["x", "distribute"],
  ["y", "distribute"]
] as const;

/** The align buttons in a row above the selection (below it when there is no room), kept inside the viewport. */
export function alignParts(selection: Box, viewport: { width: number; height: number }): Part[] {
  const width = ALIGN_BUTTONS.length * (BUTTON + BUTTON_GAP) - BUTTON_GAP;
  const left = Math.min(
    Math.max(4, selection.left + selection.width / 2 - width / 2),
    Math.max(4, viewport.width - width - 4)
  );
  const above = selection.top - BUTTON - 8;
  const top =
    above >= 4
      ? above
      : Math.min(selection.top + selection.height + 8, viewport.height - BUTTON - 4);
  return ALIGN_BUTTONS.map(([axis, mode], index) => ({
    id: `align:${axis}:${mode}`,
    x: left + index * (BUTTON + BUTTON_GAP),
    y: top,
    w: BUTTON,
    h: BUTTON,
    shape: "button",
    hit: true
  }));
}

/** New side length for a spacing handle dragged by (dx, dy) from `start` (px): outward grows a margin, inward grows a padding. */
export function spacingValue(
  kind: SpacingKind,
  side: SpacingSide,
  start: number,
  dx: number,
  dy: number
): number {
  const outward = side === "top" ? -dy : side === "bottom" ? dy : side === "left" ? -dx : dx;
  const value = Math.round(start + (kind === "margin" ? outward : -outward));
  return kind === "padding" ? Math.max(0, value) : value;
}

/** @provenance design */
const MIN_SIZE = 8;

/** New outer size for a resize handle dragged by (dx, dy); `null` keeps a side the handle does not move. */
export function resizeSize(
  handle: "e" | "s" | "se",
  start: { width: number; height: number },
  dx: number,
  dy: number
): { width: number | null; height: number | null } {
  return {
    width: handle === "s" ? null : Math.max(MIN_SIZE, Math.round(start.width + dx)),
    height: handle === "e" ? null : Math.max(MIN_SIZE, Math.round(start.height + dy))
  };
}

export interface Sibling {
  index: number;
  box: Box;
}

export interface Drop {
  /** The sibling the element is dropped next to. */
  index: number;
  position: "before" | "after";
}

const gapTo = (box: Box, x: number, y: number): number => {
  const dx = Math.max(box.left - x, 0, x - (box.left + box.width));
  const dy = Math.max(box.top - y, 0, y - (box.top + box.height));
  return Math.hypot(dx, dy);
};

/** Whether two boxes share a row (their vertical ranges overlap by half of the shorter one). */
export function sameRow(a: Box, b: Box): boolean {
  const overlap = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
  return overlap >= Math.min(a.height, b.height) / 2;
}

/**
 * Where a dragged sibling lands for a pointer at (x, y): next to the sibling
 * under it (the nearest one outside any), before its first half and after its
 * second along the way the siblings run. Null when that leaves the order as it is.
 */
export function dropTarget(
  siblings: readonly Sibling[],
  moving: number,
  x: number,
  y: number
): Drop | null {
  const movingBox = siblings.find((sibling) => sibling.index === moving)?.box;
  const others = siblings.filter((sibling) => sibling.index !== moving);
  if (!movingBox || others.length === 0) return null;
  const nearest = others.reduce((best, candidate) =>
    gapTo(candidate.box, x, y) < gapTo(best.box, x, y) ? candidate : best
  );
  const box = nearest.box;
  const position = sameRow(box, movingBox)
    ? x < box.left + box.width / 2
      ? "before"
      : "after"
    : y < box.top + box.height / 2
      ? "before"
      : "after";
  const order = siblings.map((sibling) => sibling.index);
  const at = order.indexOf(nearest.index);
  const unchanged = position === "before" ? order[at - 1] === moving : order[at + 1] === moving;
  return unchanged ? null : { index: nearest.index, position };
}

/** The line that shows a drop: along the sibling's near edge. */
export function dropLine(box: Box, drop: Drop, horizontalRun: boolean): Part {
  const before = drop.position === "before";
  if (horizontalRun) {
    const x = before ? box.left - 2 : box.left + box.width + 1;
    return { id: "drop", x, y: box.top, w: 3, h: box.height, shape: "line" };
  }
  const y = before ? box.top - 2 : box.top + box.height + 1;
  return { id: "drop", x: box.left, y, w: box.width, h: 3, shape: "line" };
}

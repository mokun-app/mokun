/**
 * Arrange operations on a selection (Miro/Mural): align and distribute,
 * proportional scaling of several items, rotation, grouping, and locking.
 * Groups and mind-map branches are selection units — `selectionUnits`
 * widens a pick to them. Pure `spec → spec`, re-normalized.
 */

import { elementBounds, type Rect } from "../whiteboard/whiteboard-geometry.js";
import { findOwnedElement, withoutCarried } from "../whiteboard/whiteboard-owners.js";
import type {
  WhiteboardElement,
  WhiteboardPoint,
  WhiteboardSpec
} from "../whiteboard/whiteboard-spec-types.js";
import { finalize, moveItems } from "./commands.js";
import { mindSubtree } from "./commands-blocks.js";
import { uid } from "./dom.js";
import { unionRect } from "./hit-test.js";

export type AlignMode = "left" | "center" | "right" | "top" | "middle" | "bottom";

function isLocked(spec: WhiteboardSpec, id: string): boolean {
  return findOwnedElement(spec, id)?.element.locked === true;
}

/** Ids a gesture or command may change: locked items stay put. */
export function unlockedIds(spec: WhiteboardSpec, ids: ReadonlyArray<string>): string[] {
  return ids.filter((id) => !isLocked(spec, id));
}

/**
 * What a pick stands for: the item and its whole group (⌘G) — and with
 * `branches`, a mind-map node's branch, which moves and deletes with it.
 */
export function selectionUnits(
  spec: WhiteboardSpec,
  ids: ReadonlyArray<string>,
  options: { branches?: boolean } = {}
): string[] {
  const out = new Set<string>();
  for (const id of ids) {
    out.add(id);
    const found = findOwnedElement(spec, id);
    const group = found?.element.group;
    if (group) {
      for (const owner of [...spec.frames, { elements: spec.elements ?? [] }]) {
        for (const element of owner.elements) if (element.group === group) out.add(element.id);
      }
    }
    if (options.branches && found?.element.kind === "shape" && found.element.mind)
      for (const child of mindSubtree(spec, id)) out.add(child);
  }
  return [...out];
}

/**
 * Board bounds of the arrangeable items among `ids` (elements and frames).
 * An item whose frame is also picked rides along with the frame, once.
 */
function rectsOf(
  spec: WhiteboardSpec,
  ids: ReadonlyArray<string>
): Array<{ id: string; rect: Rect }> {
  return withoutCarried(spec, ids).flatMap((id) => {
    const frame = spec.frames.find((item) => item.id === id);
    if (frame) return frame.locked ? [] : [{ id, rect: frame.box }];
    const found = findOwnedElement(spec, id);
    if (!found || found.element.locked) return [];
    return [{ id, rect: elementBounds(found.owner, found.element) }];
  });
}

export function alignItems(
  input: WhiteboardSpec,
  ids: ReadonlyArray<string>,
  mode: AlignMode
): WhiteboardSpec {
  const items = rectsOf(input, ids);
  const bounds = unionRect(items.map((item) => item.rect));
  if (!bounds || items.length < 2) return input;
  let spec = input;
  for (const { id, rect } of items) {
    const dx =
      mode === "left"
        ? bounds.x - rect.x
        : mode === "right"
          ? bounds.x + bounds.width - rect.x - rect.width
          : mode === "center"
            ? bounds.x + bounds.width / 2 - rect.x - rect.width / 2
            : 0;
    const dy =
      mode === "top"
        ? bounds.y - rect.y
        : mode === "bottom"
          ? bounds.y + bounds.height - rect.y - rect.height
          : mode === "middle"
            ? bounds.y + bounds.height / 2 - rect.y - rect.height / 2
            : 0;
    spec = moveItems(spec, [id], dx, dy);
  }
  return spec;
}

/** Equal gaps between neighbors along an axis; the outermost two stay put. */
export function distributeItems(
  input: WhiteboardSpec,
  ids: ReadonlyArray<string>,
  axis: "x" | "y"
): WhiteboardSpec {
  const items = rectsOf(input, ids);
  if (items.length < 3) return input;
  const start = (rect: Rect) => (axis === "x" ? rect.x : rect.y);
  const size = (rect: Rect) => (axis === "x" ? rect.width : rect.height);
  items.sort((a, b) => start(a.rect) + size(a.rect) / 2 - (start(b.rect) + size(b.rect) / 2));
  const first = items[0]!.rect;
  const last = items[items.length - 1]!.rect;
  const span = start(last) + size(last) - start(first);
  const gap = (span - items.reduce((sum, item) => sum + size(item.rect), 0)) / (items.length - 1);
  let cursor = start(first);
  let spec = input;
  for (const { id, rect } of items) {
    const delta = cursor - start(rect);
    if (delta !== 0)
      spec = moveItems(spec, [id], axis === "x" ? delta : 0, axis === "y" ? delta : 0);
    cursor += size(rect) + gap;
  }
  return spec;
}

function mapPoint(point: WhiteboardPoint, from: Rect, to: Rect): WhiteboardPoint {
  const sx = to.width / Math.max(1, from.width);
  const sy = to.height / Math.max(1, from.height);
  return { x: to.x + (point.x - from.x) * sx, y: to.y + (point.y - from.y) * sy };
}

function scaleFont(element: WhiteboardElement, factor: number): void {
  const scaled = (size: number) => Math.max(8, Math.min(200, Math.round(size * factor)));
  if (element.kind === "text" || element.kind === "sticky")
    element.fontSize = scaled(element.fontSize);
  if (element.kind === "shape" && element.fontSize !== undefined)
    element.fontSize = scaled(element.fontSize);
  if (element.kind === "table" && element.fontSize !== undefined)
    element.fontSize = scaled(element.fontSize);
}

/**
 * Scale several items as one (the group box `from` becomes `to`): boxes,
 * pen strokes, frames with their contents, free line ends, and bends map
 * along; text sizes follow the smaller factor so type never distorts.
 */
export function scaleItems(
  input: WhiteboardSpec,
  ids: ReadonlyArray<string>,
  from: Rect,
  to: Rect
): WhiteboardSpec {
  const spec = structuredClone(input);
  const sx = to.width / Math.max(1, from.width);
  const sy = to.height / Math.max(1, from.height);
  const font = Math.min(sx, sy);
  const touched = new Set<string>();
  const scaleElement = (
    owner: { box: Rect },
    element: WhiteboardElement,
    ownerBefore: Rect
  ): void => {
    if (touched.has(element.id) || element.locked) return;
    touched.add(element.id);
    if (element.kind === "stroke") {
      element.points = element.points.map((point) => mapPoint(point, from, to));
      return;
    }
    const board = {
      ...element.box,
      x: ownerBefore.x + element.box.x,
      y: ownerBefore.y + element.box.y
    };
    const moved = mapPoint(board, from, to);
    element.box = {
      x: moved.x - owner.box.x,
      y: moved.y - owner.box.y,
      width: Math.max(8, board.width * sx),
      height: Math.max(8, board.height * sy)
    };
    scaleFont(element, font);
  };
  for (const frame of spec.frames) {
    if (!ids.includes(frame.id) || frame.locked) continue;
    const before = { ...frame.box };
    const origin = mapPoint(frame.box, from, to);
    frame.box = {
      x: origin.x,
      y: origin.y,
      width: Math.max(8, frame.box.width * sx),
      height: Math.max(8, frame.box.height * sy)
    };
    for (const element of frame.elements) scaleElement(frame, element, before);
  }
  for (const id of ids) {
    const found = findOwnedElement(spec, id);
    if (found) scaleElement(found.owner, found.element, found.owner.box);
  }
  for (const connector of spec.connectors ?? []) {
    if (!ids.includes(connector.id)) continue;
    if (connector.fromPoint) connector.fromPoint = mapPoint(connector.fromPoint, from, to);
    if (connector.toPoint) connector.toPoint = mapPoint(connector.toPoint, from, to);
    if (connector.waypoints)
      connector.waypoints = connector.waypoints.map((point) => mapPoint(point, from, to));
  }
  return finalize(spec);
}

/** Turn one element to `degrees` (clockwise, around its box center). */
export function rotateItem(input: WhiteboardSpec, id: string, degrees: number): WhiteboardSpec {
  const spec = structuredClone(input);
  const found = findOwnedElement(spec, id);
  if (!found || found.element.kind === "stroke" || found.element.locked) return input;
  const normalized = (((Math.round(degrees * 10) / 10) % 360) + 360) % 360;
  if (normalized === 0) delete found.element.rotation;
  else found.element.rotation = normalized;
  return finalize(spec);
}

/** ⌘G: the selected elements become one group (frames and lines stay out). */
export function groupItems(
  input: WhiteboardSpec,
  ids: ReadonlyArray<string>
): { spec: WhiteboardSpec; group: string | undefined } {
  const spec = structuredClone(input);
  const elements = ids.flatMap((id) => {
    const found = findOwnedElement(spec, id);
    return found ? [found.element] : [];
  });
  if (elements.length < 2) return { spec: input, group: undefined };
  const group = uid("group");
  for (const element of elements) element.group = group;
  return { spec: finalize(spec), group };
}

/** ⇧⌘G: the groups of the selected elements dissolve. */
export function ungroupItems(input: WhiteboardSpec, ids: ReadonlyArray<string>): WhiteboardSpec {
  const spec = structuredClone(input);
  const groups = new Set(ids.flatMap((id) => findOwnedElement(spec, id)?.element.group ?? []));
  if (groups.size === 0) return input;
  for (const owner of [...spec.frames, { elements: spec.elements ?? [] }]) {
    for (const element of owner.elements)
      if (element.group && groups.has(element.group)) delete element.group;
  }
  return finalize(spec);
}

/** Lock or unlock elements (and frames). */
export function setLocked(
  input: WhiteboardSpec,
  ids: ReadonlyArray<string>,
  locked: boolean
): WhiteboardSpec {
  const spec = structuredClone(input);
  for (const id of ids) {
    const frame = spec.frames.find((item) => item.id === id);
    const target = frame ?? findOwnedElement(spec, id)?.element;
    if (!target) continue;
    if (locked) target.locked = true;
    else delete target.locked;
  }
  return finalize(spec);
}

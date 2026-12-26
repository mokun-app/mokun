/**
 * What a grab on the overlay's handles starts, and what a double-click
 * edits — kept out of the pointer controller so it stays a dispatcher.
 * Resize: one item resizes in its own (turned) frame, a multi-selection
 * scales as one. Double-click (Miro): text, a table cell, a card title, a
 * line's label (or a new label where the line was clicked), a frame name —
 * or a new sticky on empty board.
 */

import { elementBoardRect, rotatedBounds } from "../whiteboard/whiteboard-geometry.js";
import { findOwnedElement } from "../whiteboard/whiteboard-owners.js";
import { locate } from "./commands.js";
import { insertItem } from "./commands-insert.js";
import { selectionUnits, unlockedIds } from "./commands-arrange.js";
import { cellAt } from "./commands-blocks.js";
import { setWaypoints } from "./commands-connectors.js";
import { holdsText } from "./commands-format.js";
import type { Gesture, GestureEnv } from "./gesture.js";
import { ResizeGesture, RotateGesture, ScaleGesture } from "./gesture-transform.js";
import { hitTest, labelAt, selectionRect, unionRect, type Point } from "./hit-test.js";
import type { HandleName } from "./overlay.js";
import { enterPageElement } from "./page-focus.js";
import type { TextEditor } from "./text-editor.js";

export function resizeGesture(
  env: GestureEnv,
  handle: HandleName,
  start: Point
): Gesture | undefined {
  const state = env.context.store.state;
  if (state.readOnly || state.selection.length === 0) return undefined;
  const spec = state.spec;
  if (state.selection.length > 1) {
    const ids = unlockedIds(spec, selectionUnits(spec, state.selection));
    const origin = unionRect(
      ids.flatMap((id) => {
        const rect = selectionRect(spec, id);
        return rect ? [rotatedBounds(rect, findOwnedElement(spec, id)?.element.rotation)] : [];
      })
    );
    return origin ? new ScaleGesture(env, ids, handle, start, origin) : undefined;
  }
  const id = state.selection[0]!;
  const frame = spec.frames.find((item) => item.id === id);
  const found = frame ? undefined : findOwnedElement(spec, id);
  if (found?.element.kind === "stroke" || found?.element.locked || frame?.locked) return undefined;
  const origin = frame
    ? { ...frame.box }
    : found
      ? elementBoardRect(found.owner, found.element)
      : undefined;
  if (!origin) return undefined;
  const owner = frame ? { x: 0, y: 0 } : found!.owner.box;
  return new ResizeGesture(
    env,
    id,
    handle,
    start,
    origin,
    { x: owner.x, y: owner.y },
    found?.element.rotation ?? 0
  );
}

export function rotateGesture(env: GestureEnv, start: Point): Gesture | undefined {
  const state = env.context.store.state;
  const id = state.selection[0];
  const found = id ? findOwnedElement(state.spec, id) : undefined;
  if (!id || !found || found.element.kind === "stroke" || found.element.locked || state.readOnly)
    return undefined;
  const rect = elementBoardRect(found.owner, found.element);
  return new RotateGesture(
    env,
    id,
    { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 },
    start,
    found.element.rotation ?? 0
  );
}

/** Double-click on a bend handle: that bend goes. */
export function removeBend(env: GestureEnv, index: number): void {
  const spec = env.context.store.state.spec;
  const id = env.context.store.state.selection[0];
  const connector = (spec.connectors ?? []).find((item) => item.id === id);
  if (!id || !connector?.waypoints) return;
  env.actions.commit(
    setWaypoints(
      spec,
      id,
      connector.waypoints.filter((_, at) => at !== index)
    ),
    { selection: [id] }
  );
}

/**
 * Double-click edits only under the Select tool: with the arrow, pen, or an
 * insert tool, two quick clicks are two tool clicks — never a surprise sticky.
 */
export function doubleClickAt(env: GestureEnv, text: TextEditor, point: Point): void {
  const state = env.context.store.state;
  if (state.readOnly || state.presenting !== undefined || state.voting || state.tool !== "select")
    return;
  const label = labelAt(state.spec, point, state.camera.zoom);
  if (label) {
    text.open(label.id, { label: label.index, selectAll: true });
    return;
  }
  const hit = hitTest(state.spec, point, state.camera.zoom);
  if (hit?.kind === "element") {
    const found = locate(state.spec, hit.id);
    if (!found) return;
    // Opening a page shows it; a locked page can be looked at.
    if (found.element.kind === "page") {
      // The tile stays the selection, so the board is back with it focused.
      env.context.store.set({ selection: [found.element.id] }, "selection");
      enterPageElement(env.context, state.spec, found.element.id);
      return;
    }
    if (found.element.locked) return;
    if (found.element.kind === "table") {
      const cell = cellAt(state.spec, hit.id, point);
      if (cell) text.open(hit.id, { cell });
    } else if (holdsText(found.element) || found.element.kind === "card") text.open(hit.id);
    return;
  }
  if (hit?.kind === "connector") {
    // Miro: double-click a line to add a label right there.
    text.open(hit.id, { labelAt: point });
    return;
  }
  const frame =
    hit?.kind === "frame" ? state.spec.frames.find((item) => item.id === hit.id) : undefined;
  if (frame && point.y < frame.box.y) {
    text.open(frame.id, { selectAll: true });
    return;
  }
  // Double-click on empty space (or a frame body): a new sticky right there.
  const result = insertItem(state.spec, {
    kind: "sticky",
    at: { x: point.x - 100, y: point.y - 100 },
    color: state.stickyColor
  });
  env.actions.commit(result.spec, { selection: [result.id] });
  text.open(result.id, { isNew: true });
}

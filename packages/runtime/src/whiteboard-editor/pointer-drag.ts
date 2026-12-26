/**
 * Pointer drags that preview on the board and commit once on release: pan,
 * move (⌥ drags a copy, ⌘ skips snapping, Shift locks the axis), marquee,
 * insert and connector drawing. `pointer.ts` routes events here.
 */

import { moveItems } from "./commands.js";
import { insertItem, type InsertKind } from "./commands-insert.js";
import { selectionUnits, unlockedIds } from "./commands-arrange.js";
import { duplicateWithConnectors } from "./commands-connectors.js";
import type { GestureEnv } from "./gesture.js";
import {
  movingIds,
  normalizeRect,
  shiftedConnectors,
  shiftedRects,
  squareCorner
} from "./gesture-geometry.js";
import { elementsInRect, type Point } from "./hit-test.js";
import { finishLink, updateLink, type LinkDrag } from "./pointer-link.js";
import { snapMove, snapPointToGrid } from "./snap.js";
import type { TextEditor } from "./text-editor.js";

export type Drag =
  | { kind: "pan"; lastX: number; lastY: number }
  | {
      kind: "move";
      ids: string[];
      start: Point;
      moved: boolean;
      dx: number;
      dy: number;
      copied: boolean;
    }
  | { kind: "marquee"; start: Point; additive: string[]; clickTarget: string | undefined }
  | { kind: "insert"; tool: InsertKind; start: Point; current: Point }
  | LinkDrag;

type MoveDrag = Extract<Drag, { kind: "move" }>;

/** Advance a drag to `point`; true when the overlay needs a redraw. */
export function previewDrag(
  env: GestureEnv,
  drag: Drag,
  point: Point,
  event: PointerEvent
): boolean {
  switch (drag.kind) {
    case "pan":
      previewPan(env, drag, event);
      return false;
    case "move":
      return previewMove(env, drag, point, event);
    case "marquee":
      return previewMarquee(env, drag, point);
    case "insert":
      previewInsert(env, drag, point, event);
      return true;
    case "link":
    case "rewire":
      return previewLink(env, drag, point, event);
  }
}

function previewPan(
  env: GestureEnv,
  drag: Extract<Drag, { kind: "pan" }>,
  event: PointerEvent
): void {
  const camera = env.context.store.state.camera;
  env.context.setCamera({
    ...camera,
    x: camera.x + event.clientX - drag.lastX,
    y: camera.y + event.clientY - drag.lastY
  });
  drag.lastX = event.clientX;
  drag.lastY = event.clientY;
}

function previewMove(env: GestureEnv, drag: MoveDrag, point: Point, event: PointerEvent): boolean {
  const state = env.context.store.state;
  let dx = point.x - drag.start.x;
  let dy = point.y - drag.start.y;
  if (!drag.moved && Math.hypot(dx, dy) * state.camera.zoom < 3) return false;
  if (!drag.moved && event.altKey) dragCopies(env, drag);
  drag.moved = true;
  const spec = env.context.store.state.spec;
  // Shift locks the drag to its dominant axis; ⌘ moves without snapping.
  const lock = event.shiftKey ? (Math.abs(dx) >= Math.abs(dy) ? "y" : "x") : undefined;
  if (lock === "y") dy = 0;
  if (lock === "x") dx = 0;
  const snapped =
    event.metaKey || event.ctrlKey
      ? { dx, dy, guides: [] }
      : snapMove(spec, drag.ids, dx, dy, state.camera.zoom, state.gridSnap);
  dx = lock === "x" ? 0 : snapped.dx;
  dy = lock === "y" ? 0 : snapped.dy;
  drag.dx = dx;
  drag.dy = dy;
  const moving = movingIds(spec, drag.ids);
  const lines =
    (spec.connectors ?? []).length > 0
      ? {
          rectOf: shiftedRects(spec, moving, dx, dy),
          spec: shiftedConnectors(spec, drag.ids, dx, dy)
        }
      : undefined;
  env.board.previewMove(moving, dx, dy, lines);
  const t = env.overlay.transient;
  t.dragOffset = { dx, dy };
  t.guides = snapped.guides.filter((guide) => guide.axis !== lock);
  return true;
}

/** ⌥-drag: the copies move and the originals stay (one undo step with the move). */
function dragCopies(env: GestureEnv, drag: MoveDrag): void {
  const result = duplicateWithConnectors(env.context.store.state.spec, drag.ids);
  if (result.ids.length === 0) return;
  env.actions.commit(result.spec, { selection: result.ids });
  // Copies land a little off; the drag measures from the original spot, so shift its start.
  drag.start = { x: drag.start.x + result.offset.dx, y: drag.start.y + result.offset.dy };
  drag.ids = result.ids;
  drag.copied = true;
}

function previewMarquee(
  env: GestureEnv,
  drag: Extract<Drag, { kind: "marquee" }>,
  point: Point
): boolean {
  const state = env.context.store.state;
  const rect = normalizeRect(drag.start, point);
  env.overlay.transient.marquee = rect;
  if (rect.width * state.camera.zoom > 3 || rect.height * state.camera.zoom > 3) {
    const inside = unlockedIds(state.spec, elementsInRect(state.spec, rect));
    env.context.store.set(
      { selection: selectionUnits(state.spec, [...new Set([...drag.additive, ...inside])]) },
      "selection"
    );
    return false;
  }
  return true;
}

function previewInsert(
  env: GestureEnv,
  drag: Extract<Drag, { kind: "insert" }>,
  point: Point,
  event: PointerEvent
): void {
  // Shift draws a square (a circle with the ellipse); the grid snaps the corner.
  const corner = env.context.store.state.gridSnap ? snapPointToGrid(point) : point;
  drag.current = event.shiftKey ? squareCorner(drag.start, corner) : corner;
  env.overlay.transient.ghost = normalizeRect(drag.start, drag.current);
}

function previewLink(env: GestureEnv, drag: LinkDrag, point: Point, event: PointerEvent): boolean {
  const state = env.context.store.state;
  const t = env.overlay.transient;
  if (
    !drag.moved &&
    Math.hypot(point.x - drag.start.x, point.y - drag.start.y) * state.camera.zoom < 4
  )
    return false;
  if (!drag.moved && drag.kind === "rewire") {
    env.board.setConnectorHidden(drag.id, true);
    t.rewiring = drag.id;
  }
  drag.moved = true;
  const route = updateLink(state.spec, drag, point, state.camera.zoom, {
    straight: event.shiftKey,
    free: event.metaKey || event.ctrlKey
  });
  if (route) t.link = route;
  else delete t.link;
  return true;
}

/** Commit what a finished drag produced. A pan changes nothing in the spec. */
export function releaseDrag(env: GestureEnv, text: TextEditor, drag: Drag, point: Point): void {
  const state = env.context.store.state;
  const spec = state.spec;
  switch (drag.kind) {
    case "pan":
      break;
    case "move":
      if (drag.moved) {
        // A move that changed nothing (locked items) redraws the previewed DOM back.
        if (
          !env.actions.commit(moveItems(spec, drag.ids, drag.dx, drag.dy), {
            joinPrevious: drag.copied
          })
        )
          env.board.render(spec);
      }
      break;
    case "marquee": {
      const rect = normalizeRect(drag.start, point);
      if (rect.width * state.camera.zoom <= 3 && rect.height * state.camera.zoom <= 3) {
        env.actions.select(drag.clickTarget ? [drag.clickTarget] : drag.additive);
      }
      break;
    }
    case "insert":
      finishInsert(env, text, drag.tool, drag.start, drag.current);
      break;
    case "link":
    case "rewire": {
      if (drag.kind === "rewire") env.board.setConnectorHidden(drag.id, false);
      const result = finishLink(spec, drag, state.camera.zoom);
      if (!result) break;
      env.actions.commit(result.spec, { selection: result.selection });
      if (result.editId) text.open(result.editId, { isNew: true });
      break;
    }
  }
}

function finishInsert(
  env: GestureEnv,
  text: TextEditor,
  tool: InsertKind,
  start: Point,
  end: Point
): void {
  const store = env.context.store;
  const state = store.state;
  const rect = normalizeRect(start, end);
  const dragged = rect.width * state.camera.zoom > 8 && rect.height * state.camera.zoom > 8;
  const result = insertItem(state.spec, {
    kind: tool,
    at: dragged ? { x: rect.x, y: rect.y } : start,
    size: dragged ? { width: rect.width, height: rect.height } : undefined,
    shape: state.shape,
    color: tool === "sticky" ? state.stickyColor : "#ffffff",
    ...(tool === "emoji" ? { text: state.emoji } : {})
  });
  env.actions.commit(result.spec, { selection: [result.id] });
  if (tool !== "emoji") store.set({ tool: "select" }, "selection");
  if (tool === "text" || tool === "sticky" || tool === "card")
    text.open(result.id, { isNew: true });
}

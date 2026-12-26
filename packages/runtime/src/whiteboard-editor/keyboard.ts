/**
 * Board shortcuts (Miro / FigJam style). Keys are handled only while the
 * editor has focus and no text field is active, so a host app's own inputs
 * keep their keys.
 *
 * V select · H hand · T text · N sticky · R/O/S/D/L shapes · P pen · F frame ·
 * A arrow · C comment · M mind map · E eraser · ⌫ delete · ⌘D duplicate ·
 * ⌥⌘F frame selection · ⌘G / ⇧⌘G group / ungroup · ⇧⌘L lock · ⌘F search ·
 * ⌘K link · ⌘' snap to grid ·
 * ⌘Z/⇧⌘Z · ⌘A · ⌘S · ⌘0 100% · ⌘1 / ⇧1 fit · ⇧2 zoom to selection ·
 * arrows nudge · ↵ edit (on a mind node: sibling) · ⇥ mind-map child
 */

import type { WhiteboardSpec } from "../whiteboard/whiteboard-spec-types.js";
import type { Actions } from "./actions.js";
import type { EditorContext } from "./context.js";
import type { PointerController } from "./pointer.js";
import type { ShapeKind, Tool } from "./state.js";

const TOOL_KEYS: Record<string, Tool> = {
  v: "select",
  h: "pan",
  t: "text",
  n: "sticky",
  p: "draw",
  f: "frame",
  a: "connector",
  c: "comment",
  m: "mindmap"
};
const SHAPE_KEYS: Record<string, ShapeKind> = {
  r: "rect",
  o: "ellipse",
  l: "line",
  s: "roundRect",
  d: "diamond"
};

export function isTypingTarget(event: Event): boolean {
  const target = event.composedPath()[0] as HTMLElement | undefined;
  if (!target || !(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return target.isContentEditable || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

/** Keys while presenting: step through the frames or stop; false for any other key. */
function presentingKey(
  actions: Actions,
  spec: WhiteboardSpec,
  presenting: number,
  key: string
): boolean {
  const frames = spec.frames.filter((frame) => !frame.hidden).length;
  if (key === "escape") actions.stopPresenting();
  else if (["arrowright", "arrowdown", " ", "pagedown", "enter"].includes(key))
    actions.present(Math.min(frames - 1, presenting + 1));
  else if (["arrowleft", "arrowup", "pageup", "backspace"].includes(key))
    actions.present(Math.max(0, presenting - 1));
  else return false;
  return true;
}

/** ⌘ / Ctrl shortcuts; false when the key is not one. */
function commandKey(actions: Actions, event: KeyboardEvent, key: string): boolean {
  if (key === "z") {
    if (event.shiftKey) actions.redo();
    else actions.undo();
  } else if (key === "y") actions.redo();
  else if (key === "d") actions.duplicateSelection();
  else if (key === "g") {
    if (event.shiftKey) actions.board.ungroup();
    else actions.board.group();
  } else if (key === "l" && event.shiftKey) actions.board.toggleLock();
  else if (key === "f" && !event.altKey) actions.hooks.openSearch();
  else if (key === "k") actions.hooks.openLink();
  else if (event.key === "'") actions.toggleGrid();
  else if (event.altKey && event.code === "KeyF") actions.frameSelection();
  else if (key === "a") actions.selectAll();
  else if (key === "s") void actions.hooks.saveNow();
  else if (key === "0") actions.zoomTo(1);
  else if (key === "1") actions.zoomToFit();
  else if (key === "=" || key === "+") actions.zoomBy(1.25);
  else if (key === "-") actions.zoomBy(1 / 1.25);
  else return false;
  return true;
}

/** Keys without ⌘ / Ctrl: escape, delete, mind map, nudge, zoom and tools. */
function boardKey(
  context: EditorContext,
  actions: Actions,
  pointer: PointerController,
  event: KeyboardEvent,
  key: string
): boolean {
  const state = context.store.state;
  if (event.altKey) return false;
  if (key === "escape") {
    // Esc first drops a gesture in flight (nothing is committed), then walks back as usual.
    if (pointer.busy) pointer.cancel();
    else if (!actions.escape()) return false;
  } else if (key === "backspace" || key === "delete") {
    if (state.selection.length === 0) return false;
    actions.deleteSelection();
  } else if (key === "tab") {
    // Mind maps: Tab adds a child to the selected node (any shape becomes a node).
    if (state.selection.length !== 1 || state.readOnly) return false;
    actions.board.mindChild();
  } else if (key === "enter") {
    if (state.selection.length !== 1) return false;
    if (actions.board.isMindNode(state.selection[0]) && !event.shiftKey)
      actions.board.mindSibling();
    else actions.editSelection();
  } else if (key.startsWith("arrow")) {
    if (state.selection.length === 0) return false;
    const step = event.shiftKey ? 10 : 1;
    actions.nudge(
      key === "arrowleft" ? -step : key === "arrowright" ? step : 0,
      key === "arrowup" ? -step : key === "arrowdown" ? step : 0
    );
  } else if (event.shiftKey && event.code === "Digit1") actions.zoomToFit();
  else if (event.shiftKey && event.code === "Digit2") actions.zoomToSelection();
  else if (event.code === "Space") {
    if (!event.repeat) {
      pointer.spaceHeld = true;
      pointer.syncCursor();
    }
  } else if (event.shiftKey || event.repeat || state.readOnly) return false;
  else if (key === "e") actions.board.setPenMode("eraser");
  else if (TOOL_KEYS[key]) actions.setTool(TOOL_KEYS[key]);
  else if (SHAPE_KEYS[key]) actions.setTool("shape", SHAPE_KEYS[key]);
  else return false;
  return true;
}

export function installKeyboard(
  context: EditorContext,
  actions: Actions,
  pointer: PointerController
): void {
  const root = context.layers.root;
  root.addEventListener("keydown", (event) => {
    if (isTypingTarget(event)) return;
    const state = context.store.state;
    const key = event.key.toLowerCase();
    const command = event.metaKey || event.ctrlKey;

    if (state.presenting !== undefined) {
      if (presentingKey(actions, state.spec, state.presenting, key)) event.preventDefault();
      return;
    }

    const handled = command
      ? commandKey(actions, event, key)
      : boardKey(context, actions, pointer, event, key);
    if (handled) {
      event.preventDefault();
      event.stopPropagation();
    }
  });
  root.addEventListener("keyup", (event) => {
    if (event.code === "Space") {
      pointer.spaceHeld = false;
      pointer.syncCursor();
    }
  });
}

/**
 * Right-click menu for the selection, a line, or the empty canvas. Every
 * item calls Actions, so it matches the keyboard and the bars exactly.
 */

import type { Actions } from "./actions.js";
import { locate } from "./commands.js";
import { insertItem } from "./commands-insert.js";
import type { EditorContext } from "./context.js";
import { hitTest, type Point } from "./hit-test.js";
import type { PointerController } from "./pointer.js";
import type { TextEditor } from "./text-editor.js";
import type { MenuItem, Popovers } from "./ui-kit.js";

/** Group / lock and, for a single line, its path tools. */
function arrangeItems(
  context: EditorContext,
  actions: Actions,
  selection: string[]
): Array<MenuItem | "separator"> {
  const spec = context.store.state.spec;
  const elements = selection
    .map((id) => locate(spec, id)?.element)
    .filter((element) => element !== undefined);
  const items: Array<MenuItem | "separator"> = ["separator"];
  if (elements.length > 1 && !elements.some((element) => element.group))
    items.push({ label: "Group", icon: "group", shortcut: "⌘G", run: () => actions.board.group() });
  if (elements.some((element) => element.group))
    items.push({
      label: "Ungroup",
      icon: "ungroup",
      shortcut: "⇧⌘G",
      run: () => actions.board.ungroup()
    });
  const locked = elements.length > 0 && elements.every((element) => element.locked);
  items.push({
    label: locked ? "Unlock" : "Lock",
    icon: locked ? "unlock" : "lock",
    shortcut: "⇧⌘L",
    run: () => actions.board.toggleLock()
  });
  const line =
    selection.length === 1
      ? (spec.connectors ?? []).find((item) => item.id === selection[0])
      : undefined;
  if (line) {
    items.push(
      "separator",
      { label: "Add label", icon: "text", run: () => actions.hooks.editText(line.id) },
      { label: "Insert shape", icon: "shapes", run: () => actions.board.insertShapeOnLine() },
      ...(line.waypoints
        ? [{ label: "Reset path", icon: "curved", run: () => actions.board.resetPath() }]
        : [])
    );
  }
  return items;
}

/** "Hide from board" for the selected design pages, when the host can keep a page off the board. */
function hidePageItems(context: EditorContext, selection: string[]): Array<MenuItem | "separator"> {
  const hide = context.host.hidePage?.bind(context.host);
  const pages = selection.flatMap((id) => {
    const element = locate(context.store.state.spec, id)?.element;
    return element?.kind === "page" && !element.missing ? [element.page] : [];
  });
  if (!hide || pages.length === 0) return [];
  return [
    "separator",
    {
      label: context.host.hidePageLabel ?? "Hide from board",
      icon: "eyeOff",
      run: () => pages.forEach((page) => hide(page))
    }
  ];
}

/** Menu of a selection: edit, clipboard, arrange and order. */
function selectionItems(
  context: EditorContext,
  actions: Actions,
  selection: string[]
): Array<MenuItem | "separator"> {
  return [
    { label: "Comment", icon: "comment", run: () => actions.commentOnSelection() },
    { label: "Edit text", icon: "text", shortcut: "↵", run: () => actions.editSelection() },
    "separator",
    { label: "Copy", icon: "duplicate", shortcut: "⌘C", run: () => actions.hooks.copy() },
    { label: "Cut", shortcut: "⌘X", run: () => actions.hooks.cut() },
    { label: "Duplicate", shortcut: "⌘D", run: () => actions.duplicateSelection() },
    ...(selection.some((id) => locate(context.store.state.spec, id))
      ? [
          {
            label: "Create frame",
            icon: "frame",
            shortcut: "⌥⌘F",
            run: () => actions.frameSelection()
          }
        ]
      : []),
    ...arrangeItems(context, actions, selection),
    ...hidePageItems(context, selection),
    "separator",
    { label: "Bring to front", icon: "front", run: () => actions.reorder(true) },
    { label: "Send to back", icon: "back", run: () => actions.reorder(false) },
    {
      label: "Zoom to selection",
      icon: "focus",
      shortcut: "⇧2",
      run: () => actions.zoomToSelection()
    },
    "separator",
    {
      label: "Delete",
      icon: "trash",
      shortcut: "⌫",
      danger: true,
      run: () => actions.deleteSelection()
    }
  ];
}

/** Menu of the empty canvas: add at the pointer (unless read-only) and zoom. */
function canvasItems(
  context: EditorContext,
  actions: Actions,
  text: TextEditor,
  point: Point
): Array<MenuItem | "separator"> {
  const items: Array<MenuItem | "separator"> = [];
  const addAt = (kind: "sticky" | "text" | "frame") => () => {
    const result = insertItem(context.store.state.spec, {
      kind,
      at: kind === "sticky" ? { x: point.x - 100, y: point.y - 100 } : point,
      color: context.store.state.stickyColor
    });
    actions.commit(result.spec, { selection: [result.id] });
    if (kind !== "frame") text.open(result.id, { isNew: true });
  };
  if (!context.store.state.readOnly) {
    items.push(
      {
        label: "Paste",
        icon: "duplicate",
        shortcut: "⌘V",
        run: () => actions.hooks.pasteFromMemory()
      },
      { label: "Add sticky here", icon: "sticky", run: addAt("sticky") },
      { label: "Add text here", icon: "text", run: addAt("text") },
      { label: "Add frame here", icon: "frame", run: addAt("frame") },
      {
        label: "Comment here",
        icon: "comment",
        run: () => actions.addCommentAt({ x: point.x, y: point.y })
      },
      "separator",
      { label: "Select all", shortcut: "⌘A", run: () => actions.selectAll() }
    );
  }
  items.push(
    { label: "Zoom to fit", icon: "fit", shortcut: "⇧1", run: () => actions.zoomToFit() },
    { label: "Zoom to 100%", shortcut: "⌘0", run: () => actions.zoomTo(1) }
  );
  return items;
}

/** Open the menu at the pointer, kept inside the board. */
function showMenuAtPointer(
  context: EditorContext,
  popovers: Popovers,
  items: Array<MenuItem | "separator">,
  event: MouseEvent
): void {
  const at = {
    left: event.clientX,
    top: event.clientY,
    right: event.clientX,
    bottom: event.clientY,
    width: 0,
    height: 0
  };
  const menu = popovers.menu(items);
  popovers.show(menu, at, "below");
  const bounds = context.layers.root.getBoundingClientRect();
  menu.style.left = `${Math.min(event.clientX - bounds.left, bounds.width - menu.offsetWidth - 8)}px`;
  menu.style.top = `${Math.min(event.clientY - bounds.top, bounds.height - menu.offsetHeight - 8)}px`;
}

/** Right-click menu for the selection or the empty canvas. */
export function installContextMenu(
  context: EditorContext,
  actions: Actions,
  popovers: Popovers,
  pointer: PointerController,
  text: TextEditor
): void {
  context.layers.viewport.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    const state = context.store.state;
    if (state.presenting !== undefined) return;
    const point = context.boardPoint(event.clientX, event.clientY);
    pointer.lastBoardPoint = point;
    const hit = hitTest(state.spec, point, state.camera.zoom);
    if (hit && !state.selection.includes(hit.id)) actions.select([hit.id]);
    const selection = context.store.state.selection;
    const items =
      !state.readOnly && selection.length > 0
        ? selectionItems(context, actions, selection)
        : canvasItems(context, actions, text, point);
    showMenuAtPointer(context, popovers, items, event);
  });
}

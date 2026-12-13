/**
 * The web view's own page behaviour that a desktop app does not have: the
 * browser's right-click menu (Back, Reload, Save as, Print, Inspect) and the
 * reload keys, which would restart the whole window and drop what is on it.
 * The app's own context menus run first and claim the event; text keeps the
 * system text menu (cut, copy, paste) where a person edits or has selected.
 */

/** Where the system text menu belongs: fields, editors, terminals. */
const EDITABLE =
  'input, textarea, [contenteditable]:not([contenteditable="false"]), .cm-editor, .xterm';

/** True when the web view's menu is the text menu a native app shows here too. */
export function keepsTextMenu(target: EventTarget | null, selection: Selection | null): boolean {
  if (!(target instanceof Element)) return false;
  if (target.closest(EDITABLE)) return true;
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return false;
  const range = selection.getRangeAt(0);
  return range.intersectsNode(target);
}

/** F5, Ctrl+R and their hard-reload variants. */
export function isReloadKey(event: KeyboardEvent): boolean {
  if (event.key === "F5") return true;
  return (
    (event.ctrlKey || event.metaKey) && !event.altKey && (event.key === "r" || event.key === "R")
  );
}

/** Installs both guards on a document; returns the uninstaller. */
export function guardPageDefaults(doc: Document): () => void {
  const onContextMenu = (event: MouseEvent): void => {
    if (event.defaultPrevented || keepsTextMenu(event.target, doc.getSelection())) return;
    event.preventDefault();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (!event.defaultPrevented && isReloadKey(event)) event.preventDefault();
  };
  doc.addEventListener("contextmenu", onContextMenu);
  doc.addEventListener("keydown", onKeyDown);
  return () => {
    doc.removeEventListener("contextmenu", onContextMenu);
    doc.removeEventListener("keydown", onKeyDown);
  };
}

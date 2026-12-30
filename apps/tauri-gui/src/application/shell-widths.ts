/** The user-dragged column widths and where they are kept. */

import { defaultStorage, readJson, removeKey, writeJson, type StorageLike } from "./storage.js";

/** `designPreview` is the browser while it shows a design project (Swift `designPreviewWidth`). */
export type ShellColumn =
  "sidebar" | "inspector" | "canvas" | "editor" | "browser" | "designPreview" | "changes";

/** Swift-parity storage keys for the user-dragged widths. */
export const SHELL_WIDTH_KEYS: Readonly<Record<ShellColumn, string>> = {
  sidebar: "mokun.sidebarWidth",
  inspector: "mokun.inspectorWidth",
  canvas: "mokun.canvasSplitWidth",
  editor: "mokun.editorSplitWidth",
  browser: "mokun.browserSplitWidth",
  designPreview: "mokun.designPreviewWidth",
  changes: "mokun.changesSplitWidth"
};

/** Persisted widths; anything but a positive finite number means "default". */
export function readPersistedWidths(
  storage: StorageLike | null = defaultStorage()
): Record<ShellColumn, number | null> {
  const read = (column: ShellColumn): number | null => {
    const value = readJson<unknown>(storage, SHELL_WIDTH_KEYS[column]);
    return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
  };
  return {
    sidebar: read("sidebar"),
    inspector: read("inspector"),
    canvas: read("canvas"),
    editor: read("editor"),
    browser: read("browser"),
    designPreview: read("designPreview"),
    changes: read("changes")
  };
}

/** Written on drag end only; null (double-click reset) forgets the width. */
export function persistShellWidth(
  column: ShellColumn,
  width: number | null,
  storage: StorageLike | null = defaultStorage()
): void {
  if (width === null) removeKey(storage, SHELL_WIDTH_KEYS[column]);
  else writeJson(storage, SHELL_WIDTH_KEYS[column], Math.round(width));
}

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

export interface ShellWidths {
  widths: Record<ShellColumn, number | null>;
  rooms: Partial<Record<ShellColumn, number>>;
}

export const DEFAULT_WIDTHS: ShellWidths["widths"] = {
  sidebar: null,
  inspector: null,
  canvas: null,
  editor: null,
  browser: null,
  designPreview: null,
  changes: null
};

const COLUMNS = Object.keys(SHELL_WIDTH_KEYS) as ShellColumn[];
const roomKey = (column: ShellColumn): string => `${SHELL_WIDTH_KEYS[column]}Room`;

function readSize(storage: StorageLike | null, key: string): number | null {
  const value = readJson<unknown>(storage, key);
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

/** Persisted widths; anything but a positive finite number means "default". */
export function readPersistedWidths(
  storage: StorageLike | null = defaultStorage()
): ShellWidths["widths"] {
  const widths = { ...DEFAULT_WIDTHS };
  for (const column of COLUMNS) widths[column] = readSize(storage, SHELL_WIDTH_KEYS[column]);
  return widths;
}

export function readPersistedRooms(
  storage: StorageLike | null = defaultStorage()
): ShellWidths["rooms"] {
  const rooms: ShellWidths["rooms"] = {};
  for (const column of COLUMNS) {
    const room = readSize(storage, roomKey(column));
    if (room !== null) rooms[column] = room;
  }
  return rooms;
}

/** Written on drag end only; null (double-click reset) forgets the width and its room. */
export function persistShellWidth(
  column: ShellColumn,
  width: number | null,
  storage: StorageLike | null = defaultStorage(),
  room?: number
): void {
  if (width === null) removeKey(storage, SHELL_WIDTH_KEYS[column]);
  else writeJson(storage, SHELL_WIDTH_KEYS[column], Math.round(width));
  if (width === null || room === undefined) removeKey(storage, roomKey(column));
  else writeJson(storage, roomKey(column), Math.round(room));
}

/** `room`: what chat and companion share while a companion's width is set. */
export function shellColumnWidthSet<S extends ShellWidths>(
  state: S,
  column: ShellColumn,
  width: number | null,
  room?: number
): S {
  const next = width === null ? null : Math.round(width);
  const nextRoom = next === null || room === undefined ? undefined : Math.round(room);
  if (state.widths[column] === next && state.rooms[column] === nextRoom) return state;
  const { [column]: _replaced, ...others } = state.rooms;
  return {
    ...state,
    widths: { ...state.widths, [column]: next },
    rooms: nextRoom === undefined ? others : { ...others, [column]: nextRoom }
  };
}

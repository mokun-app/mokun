/** Whether the bottom terminal drawer was left open (Swift `bottomTerminalVisible`, @AppStorage). */

import { defaultStorage, readJson, writeJson, type StorageLike } from "./storage.js";

const TERMINAL_KEY = "mokun.bottomTerminalVisible";

/** Defaults to hidden; a malformed value counts as hidden. */
export function readPersistedTerminalOpen(storage: StorageLike | null = defaultStorage()): boolean {
  return readJson<unknown>(storage, TERMINAL_KEY) === true;
}

export function persistTerminalOpen(
  open: boolean,
  storage: StorageLike | null = defaultStorage()
): void {
  writeJson(storage, TERMINAL_KEY, open);
}

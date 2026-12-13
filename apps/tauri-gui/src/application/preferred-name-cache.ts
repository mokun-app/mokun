/**
 * The name Mokun calls the user, kept on this computer so a screen that has no
 * runtime yet (the Code start view) can greet by name. The runtime setting
 * `preferredName` stays the owner: whoever reads or writes it refreshes this copy.
 */

import { defaultStorage, readJson, writeJson, type StorageLike } from "./storage.js";

const KEY = "mokun.preferredName";

export function readCachedPreferredName(storage: StorageLike | null = defaultStorage()): string {
  try {
    const value = readJson<unknown>(storage, KEY);
    return typeof value === "string" ? value : "";
  } catch {
    return "";
  }
}

export function cachePreferredName(
  name: string,
  storage: StorageLike | null = defaultStorage()
): void {
  try {
    writeJson(storage, KEY, name);
  } catch {
    // A full or blocked store only costs the greeting its name until the runtime answers.
  }
}

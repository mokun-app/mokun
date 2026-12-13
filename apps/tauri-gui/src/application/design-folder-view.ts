/**
 * Which folders of the Design sidebar are open — a viewer's convenience
 * remembered across launches (Swift `DesignFolderViewState`). Browser storage
 * holds only this; an unreadable value is "all closed".
 */

import { defaultStorage, readJson, writeJson, type StorageLike } from "./storage.js";

const EXPANDED_KEY = "mokun.designFolderExpanded";

export function readExpandedDesignFolders(
  storage: StorageLike | null = defaultStorage()
): ReadonlySet<string> {
  const value = readJson<unknown>(storage, EXPANDED_KEY);
  return new Set(
    Array.isArray(value)
      ? value.filter((id): id is string => typeof id === "string" && id !== "")
      : []
  );
}

export function persistExpandedDesignFolders(
  expanded: ReadonlySet<string>,
  storage: StorageLike | null = defaultStorage()
): void {
  writeJson(storage, EXPANDED_KEY, [...expanded].sort());
}

/** `open` forces the state, absent toggles; the same set comes back when nothing changes. */
export function withFolderExpanded(
  expanded: ReadonlySet<string>,
  folderId: string,
  open?: boolean
): ReadonlySet<string> {
  const next = open ?? !expanded.has(folderId);
  if (expanded.has(folderId) === next) return expanded;
  const copy = new Set(expanded);
  if (next) copy.add(folderId);
  else copy.delete(folderId);
  return copy;
}

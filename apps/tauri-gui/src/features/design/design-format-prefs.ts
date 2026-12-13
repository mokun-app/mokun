/**
 * Whether the start page's "Format" grid is open (Swift `designTemplateGridExpanded`,
 * default open), remembered per viewer. An unreadable value is the default.
 */

import {
  defaultStorage,
  readJson,
  writeJson,
  type StorageLike
} from "../../application/storage.js";

const KEY = "mokun.designTemplateGridExpanded";

export function readDesignFormatExpanded(storage: StorageLike | null = defaultStorage()): boolean {
  return readJson<unknown>(storage, KEY) !== false;
}

export function persistDesignFormatExpanded(
  expanded: boolean,
  storage: StorageLike | null = defaultStorage()
): void {
  writeJson(storage, KEY, expanded);
}

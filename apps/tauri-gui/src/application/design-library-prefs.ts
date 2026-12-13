/**
 * The Design start page's Projects view choices — order and grid / list —
 * remembered per viewer (Swift `designProjectSort` / `designProjectLayout`).
 * Browser storage holds only this convenience; an unknown or unreadable value
 * is the default.
 */

import { defaultStorage, readJson, writeJson, type StorageLike } from "./storage.js";

export type DesignProjectSort = "viewed" | "edited" | "name";
export type DesignProjectLayout = "grid" | "list";

const SORT_KEY = "mokun.designProjectSort";
const LAYOUT_KEY = "mokun.designProjectLayout";

const SORTS: readonly DesignProjectSort[] = ["viewed", "edited", "name"];
const LAYOUTS: readonly DesignProjectLayout[] = ["grid", "list"];

export function readDesignProjectSort(
  storage: StorageLike | null = defaultStorage()
): DesignProjectSort {
  const value = readJson<unknown>(storage, SORT_KEY);
  return SORTS.find((sort) => sort === value) ?? "viewed";
}

export function persistDesignProjectSort(
  sort: DesignProjectSort,
  storage: StorageLike | null = defaultStorage()
): void {
  writeJson(storage, SORT_KEY, sort);
}

export function readDesignProjectLayout(
  storage: StorageLike | null = defaultStorage()
): DesignProjectLayout {
  const value = readJson<unknown>(storage, LAYOUT_KEY);
  return LAYOUTS.find((layout) => layout === value) ?? "grid";
}

export function persistDesignProjectLayout(
  layout: DesignProjectLayout,
  storage: StorageLike | null = defaultStorage()
): void {
  writeJson(storage, LAYOUT_KEY, layout);
}

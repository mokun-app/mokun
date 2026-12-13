/**
 * Client-local storage seam. One place that touches `localStorage` (guarded
 * for node/SSR) so preference owners — workspace, shell prefs — share it
 * instead of each re-deriving null/parse/stringify handling.
 */

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export function defaultStorage(): StorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function readJson<T>(storage: StorageLike | null, key: string): T | null {
  if (!storage) return null;
  const raw = storage.getItem(key);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function writeJson(storage: StorageLike | null, key: string, value: unknown): void {
  if (!storage) return;
  storage.setItem(key, JSON.stringify(value));
}

export function removeKey(storage: StorageLike | null, key: string): void {
  if (!storage) return;
  storage.removeItem(key);
}

/**
 * Which Code folders the user pinned and the order they placed the others in (Swift
 * `RecentProjectsStore.pinned` / `.order`): a viewer's own arrangement of the sidebar's folder list,
 * kept across launches and keyed by `workspacePathKey`. The tree pins and places through the Chat
 * tree's own moves (`project-order.ts`); this only remembers the outcome.
 */

import { defaultStorage, readJson, writeJson, type StorageLike } from "./storage.js";

/** What the user decided about the folders' places: pinned ones lead, `order` ranks the rest. */
export interface CodeFolderRanking {
  /** `workspacePathKey` ids. */
  pinned: ReadonlySet<string>;
  /** `workspacePathKey` ids, first to last; a folder missing here is unranked. */
  order: readonly string[];
}

export const NO_FOLDER_RANKING: CodeFolderRanking = { pinned: new Set(), order: [] };

const KEY = "mokun.codeFolderOrder";

function ids(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((id): id is string => typeof id === "string" && id !== "")
    : [];
}

/** An unreadable value is "nothing pinned, nothing placed". */
export function readCodeFolderRanking(
  storage: StorageLike | null = defaultStorage()
): CodeFolderRanking {
  const value = readJson<{ pinned?: unknown; order?: unknown }>(storage, KEY);
  return { pinned: new Set(ids(value?.pinned)), order: ids(value?.order) };
}

export function persistCodeFolderRanking(
  ranking: CodeFolderRanking,
  storage: StorageLike | null = defaultStorage()
): void {
  writeJson(storage, KEY, { pinned: [...ranking.pinned].sort(), order: ranking.order });
}

/** `ranking` with `id` pinned or unpinned; the same object when nothing changes. */
export function withFolderPinned(
  ranking: CodeFolderRanking,
  id: string,
  pinned: boolean
): CodeFolderRanking {
  if (ranking.pinned.has(id) === pinned) return ranking;
  const next = new Set(ranking.pinned);
  if (pinned) next.add(id);
  else next.delete(id);
  return { ...ranking, pinned: next };
}

/** `ranking` placing the listed folders in `order` (a move stores every listed folder's place). */
export function withFolderOrder(
  ranking: CodeFolderRanking,
  order: readonly string[]
): CodeFolderRanking {
  return { ...ranking, order: [...order] };
}

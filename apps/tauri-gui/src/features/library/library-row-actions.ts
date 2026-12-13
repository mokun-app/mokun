/**
 * What one file of the list offers (pure): Keep for a chat's file, In context for any kept file,
 * Delete for a kept file the project can address through a chat. The same rules as the Mac's
 * `LibraryPage` (`keepAction` / `contextAction`); the runtime refuses what it must.
 */

import {
  canPromoteLibraryEntry,
  isInContextEntry,
  libraryTop,
  type LibraryEntry
} from "./library-model.js";

export type ContextAction = "add" | "remove" | "keepAndAdd";

export interface LibraryRowActions {
  keep: boolean;
  context: ContextAction | null;
  /** The chat the delete is sent through; null: this file cannot be deleted from here. */
  deleteThrough: string | null;
}

export function libraryRowActions(
  entry: LibraryEntry,
  chatForRemoval: string | null
): LibraryRowActions {
  const canKeep = canPromoteLibraryEntry(entry);
  const kept = entry.area === "library";
  return {
    keep: canKeep,
    context: isInContextEntry(entry) ? "remove" : kept ? "add" : canKeep ? "keepAndAdd" : null,
    deleteThrough: kept && libraryTop(entry.path) !== null ? chatForRemoval : null
  };
}

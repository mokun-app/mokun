/**
 * A Folder-tab row held over the composer. The tree and the composer sit in
 * different panes, and the drag follows the pointer (`usePointerDrag`), so the
 * tree reports here what it holds over which taker and the composer listens.
 * A taker marks its element with {@link FOLDER_REFERENCE_TARGET}.
 */

/** Marks an element that takes a dragged Folder-tab row; the value names the taker. */
export const FOLDER_REFERENCE_TARGET = "data-folder-reference-target";

export type FolderReferenceDrag =
  /** The taker the held row is over now; null when it is over none. */
  | { kind: "over"; target: string | null }
  /** The row (folder-relative path) was released on a taker. */
  | { kind: "drop"; target: string; path: string };

const listeners = new Set<(drag: FolderReferenceDrag) => void>();

export function reportFolderReferenceDrag(drag: FolderReferenceDrag): void {
  for (const listener of [...listeners]) listener(drag);
}

/** Returns the unsubscribe. */
export function onFolderReferenceDrag(listener: (drag: FolderReferenceDrag) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

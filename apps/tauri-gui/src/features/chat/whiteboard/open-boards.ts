/**
 * The boards whose editor may still hold something not on disk: the ones on screen and the ones
 * just taken down. A quit or window close waits for them through the leave guard, as the Mac
 * awaits `mokunWhiteboardHostFlush` before its web view goes. An editor whose save was refused is
 * kept, retrying, until a save lands.
 */

import type { WhiteboardEditorHandle } from "@mokun/runtime/whiteboard-editor";

type Editor = Pick<WhiteboardEditorHandle, "flush" | "destroy">;

/** What the board's host knows about its saves. */
export interface BoardSaves {
  /** The last save did not land. */
  readonly refused: boolean;
  onSaveSettled: (listener: () => void) => () => void;
}

export interface OpenBoard {
  /** The user did something on the board since its last flush. */
  touch: () => void;
  /**
   * The view goes away: an open text field is committed at once and the save goes out. The editor
   * ends once its saves have landed, however long the one under way takes.
   */
  close: () => void;
}

interface Entry {
  editor: Editor;
  saves: BoardSaves;
  path: string;
  touched: boolean;
  closed: boolean;
}

const entries = new Set<Entry>();
const listeners = new Set<() => void>();
const closing = new Map<string, Promise<void>>();

function notify(): void {
  for (const listener of [...listeners]) listener();
}

const unsaved = (entry: Entry): boolean => entry.touched || entry.saves.refused;

/** Ends a closed board's editor once nothing of it is left to save. */
function release(entry: Entry): void {
  if (!entry.closed || unsaved(entry) || !entries.delete(entry)) return;
  entry.editor.destroy();
}

async function flushEntry(entry: Entry): Promise<void> {
  await entry.editor.flush();
  entry.touched = false;
  release(entry);
  notify();
}

export function openBoard(path: string, editor: Editor, saves: BoardSaves): OpenBoard {
  const entry: Entry = { editor, saves, path, touched: false, closed: false };
  entries.add(entry);
  const unsubscribe = saves.onSaveSettled(() => {
    // The editor's own retry may land after the view is gone.
    if (entry.closed && !saves.refused) {
      entry.touched = false;
      release(entry);
      if (!entries.has(entry)) unsubscribe();
    }
    notify();
  });
  return {
    touch: () => {
      if (entry.touched) return;
      entry.touched = true;
      notify();
    },
    close: () => {
      entry.closed = true;
      // Unsaved until the flush says otherwise: a quit meanwhile waits for it.
      entry.touched = true;
      const done = flushEntry(entry)
        .catch(() => undefined)
        .then(() => {
          if (closing.get(entry.path) === done) closing.delete(entry.path);
        });
      closing.set(entry.path, done);
      notify();
    }
  };
}

/** For a board of `path` that was just taken down: resolves once its write has been answered. */
export function boardClosing(path: string): Promise<void> | undefined {
  return closing.get(path);
}

/** The leave-guard probe over every board. */
export const openBoards = {
  isDirty: (): boolean => [...entries].some(unsaved),
  flush: (): Promise<unknown> => Promise.all([...entries].map(flushEntry)),
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }
};

/**
 * The boards whose editor may still hold something not on disk: the ones on screen and the ones
 * just taken down. A quit or window close waits for them through the leave guard, as the Mac
 * awaits `mokunWhiteboardHostFlush` before its web view goes.
 */

import type { WhiteboardEditorHandle } from "@mokun/runtime/whiteboard-editor";
import { QUIT_FLUSH_MS } from "../../../application/leave-guard.js";

type Editor = Pick<WhiteboardEditorHandle, "flush" | "destroy">;

export interface OpenBoard {
  /** The user did something on the board since its last flush. */
  touch: () => void;
  /**
   * The view goes away: an open text field is committed at once, the save goes out, and the editor
   * ends when the host answered, or after the bound when it never does.
   */
  close: () => void;
}

interface Entry {
  editor: Editor;
  path: string;
  touched: boolean;
}

const entries = new Set<Entry>();
const listeners = new Set<() => void>();
const closing = new Map<string, Promise<void>>();

function notify(): void {
  for (const listener of [...listeners]) listener();
}

async function flushEntry(entry: Entry): Promise<void> {
  await entry.editor.flush();
  if (!entry.touched) return;
  entry.touched = false;
  notify();
}

export function openBoard(path: string, editor: Editor): OpenBoard {
  const entry: Entry = { editor, path, touched: false };
  entries.add(entry);
  return {
    touch: () => {
      if (entry.touched) return;
      entry.touched = true;
      notify();
    },
    close: () => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const bound = new Promise<void>((resolve) => {
        timer = setTimeout(resolve, QUIT_FLUSH_MS);
      });
      const done = Promise.race([flushEntry(entry).catch(() => undefined), bound]).then(() => {
        clearTimeout(timer);
        entry.editor.destroy();
        entries.delete(entry);
        if (closing.get(entry.path) === done) closing.delete(entry.path);
        notify();
      });
      closing.set(entry.path, done);
    }
  };
}

/** For a board of `path` that was just taken down: resolves once it has written what it held. */
export function boardClosing(path: string): Promise<void> | undefined {
  return closing.get(path);
}

/** The leave-guard probe over every board. */
export const openBoards = {
  isDirty: (): boolean => [...entries].some((entry) => entry.touched),
  flush: (): Promise<unknown> => Promise.all([...entries].map(flushEntry)),
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }
};

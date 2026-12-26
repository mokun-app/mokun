/**
 * Native backends: one `fs.watch` handle for a whole tree (FSEvents on macOS,
 * ReadDirectoryChangesW on Windows), and a directory-level watch for a root
 * that is a single file.
 */

import path from "node:path";

import { noteSuppressedError } from "../utils/unknown-error.js";
import {
  mapRawEvent,
  statKind,
  type FsWatchHandle,
  type WatchBackend,
  type WatchBackendContext,
  type WatchBackendHandle
} from "./fs-watcher-backend.js";

function closeQuietly(handle: FsWatchHandle | null): void {
  try {
    handle?.close();
  } catch (error) {
    noteSuppressedError("fs-watcher-native.close", error, "best-effort");
  }
}

function openWatch(
  context: WatchBackendContext,
  target: string,
  recursive: boolean,
  onRaw: (eventType: string, filename: string | null) => void
): WatchBackendHandle {
  let handle: FsWatchHandle | null = null;
  try {
    handle = context.watch(target, { recursive }, onRaw);
    handle.on("error", context.fail);
  } catch (error) {
    context.fail(error);
  }
  return {
    ready: Promise.resolve(),
    close: () => {
      const open = handle;
      handle = null;
      closeQuietly(open);
    }
  };
}

/** The `.gitignore` files decide the noise set, so touching one reloads it. */
export const GITIGNORE_FILE_NAME = ".gitignore";

export const startNativeBackend: WatchBackend = (context) =>
  openWatch(context, context.root, true, (eventType, filename) => {
    if (!filename) return;
    const absolute = path.join(context.root, filename);
    if (context.noise.isNoise(absolute)) return;
    if (path.basename(filename) === GITIGNORE_FILE_NAME) void context.noise.reload();
    const event = mapRawEvent(eventType, statKind(absolute), false);
    if (event) context.emit({ event, path: filename });
  });

/**
 * A root that is a file — or not there yet: the parent directory is watched
 * (non-recursively) and only the file's own name is reported, so a file that
 * appears later is picked up.
 */
export const startFileBackend: WatchBackend = (context) => {
  const name = path.basename(context.root);
  return openWatch(context, path.dirname(context.root), false, (eventType, filename) => {
    if (filename !== name) return;
    const event = mapRawEvent(eventType, statKind(context.root), false);
    if (event && event !== "addDir") context.emit({ event, path: name });
  });
};

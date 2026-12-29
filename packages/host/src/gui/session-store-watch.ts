// ── Cross-process session sync ─────────────────────────────────────────────
// Every runtime on this disk writes the shared session store; this one watches
// it and brings its client list and live chats up to date.
import { watch, type FSWatcher } from "node:fs";
import {
  noteSuppressedError,
  onSessionRecordUpdated,
  sessionDbPathFor
} from "@mokun/runtime";
import { registerHardShutdownHook } from "./hard-shutdown.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { isScopeBusy } from "./session-scope.js";
import { syncScopeFromDisk } from "./session-peer-sync.js";

/**
 * Quiet time after the last write to the session store before the session list is re-broadcast:
 * one WAL commit touches several files.
 * @provenance design
 */
const SESSION_WATCH_DEBOUNCE_MS = 400;

/**
 * Live cross-process sync: every runtime on this disk (the chat runtime, each
 * code runtime, a CLI or bench run) writes the shared session store. Each
 * watches it so the others' writes/deletes propagate within a moment (debounced):
 * - always re-broadcast the session list so clients refresh — in code mode too:
 *   the Mac is attached to one workspace's runtime and learns of a chat another
 *   workspace's runtime (bench driver, agent) creates only through the store;
 * - a live chat a peer advanced while it was idle adopts it: `mokun exec --continue`
 *   writes into chats of a code runtime as a phone's runtime does into the chat one's;
 * - a live chat whose file a peer DELETED (real, previously-saved chat) is
 *   abandoned so our autosave can't resurrect it.
 * A busy chat (running, or waiting on the user) is never touched
 * (last-write-wins; `claimScopeForRun` keeps two processes from running one chat). Must run after the IpcServer has started.
 */
export function setupCrossProcessSessionWatch(ctx: GuiRuntimeContext, sessionsDir: string): void {
  let watchDebounce: ReturnType<typeof setTimeout> | null = null;
  // Our own record edits (rename, filing) change the stored revision like a peer's
  // write does; a chat that was in sync stays in sync through them.
  registerHardShutdownHook(
    onSessionRecordUpdated(({ id, previousRevision, revision }) => {
      const scope = ctx.sessionHost.get(id);
      if (scope && scope.syncedRevision === previousRevision) scope.syncedRevision = revision;
    })
  );
  const onStoreChange = () => {
    if (watchDebounce) clearTimeout(watchDebounce);
    watchDebounce = setTimeout(() => {
      ctx.ipcServer.broadcastSessionListUpdated();
      for (const scope of ctx.sessionHost.liveScopes()) {
        if (!isScopeBusy(scope)) syncScopeFromDisk(ctx, scope);
      }
    }, SESSION_WATCH_DEBOUNCE_MS);
    watchDebounce.unref?.();
  };
  // A WAL commit rewrites `sessions.db-wal` in place and adds no directory
  // entry; kqueue (macOS) reports that only to a watcher on the file itself.
  // The file is re-armed on every directory event: it appears with the first
  // connection and is replaced when the last one closes.
  const walPath = `${sessionDbPathFor(sessionsDir)}-wal`;
  let walWatcher: FSWatcher | null = null;
  const armWalWatch = () => {
    if (walWatcher) return;
    try {
      const armed = watch(walPath, { persistent: false }, (event) => {
        if (event === "rename") {
          armed.close();
          walWatcher = null;
        }
        onStoreChange();
      });
      armed.on("error", () => {
        armed.close();
        walWatcher = null;
      });
      walWatcher = armed;
    } catch (err) {
      noteSuppressedError("session-store-watch.walWatch", err, "probe"); // no WAL file yet
    }
  };
  try {
    const watcher = watch(sessionsDir, { persistent: false }, () => {
      armWalWatch();
      onStoreChange();
    });
    registerHardShutdownHook(() => {
      watcher.close();
      walWatcher?.close();
    });
    armWalWatch();
  } catch (err) {
    console.error("[gui-server] session watch failed:", err);
  }
}

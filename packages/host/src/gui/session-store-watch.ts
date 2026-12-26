// ── Cross-process session sync ─────────────────────────────────────────────
// Every runtime on this disk writes the shared session store; this one watches
// it and brings its client list and live chats up to date.
import { watch, type FSWatcher } from "node:fs";
import {
  noteSuppressedError,
  adoptPeerMainModelPick,
  onSessionRecordUpdated,
  restoreSessionMessages,
  sessionDbPathFor,
  sessionStoredUpdatedAt,
  toProviderHistoryMessages,
  mainPickOf
} from "@mokun/runtime";
import { registerHardShutdownHook } from "./hard-shutdown.js";
import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { isScopeBusy, type SessionScope } from "./session-scope.js";
import { chatProjectRootFor } from "./session-worktree-wiring.js";
import { restoreSessionPinsFromRecord } from "./session-pins-wiring.js";
import {
  hydrateContextEpochFromSession,
  loadSessionMigrating,
  restoreWorkingFolderFromSession
} from "./session-persist.js";
import { refocusAfterRemoval } from "./session-lifecycle.js";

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
 * - chat mode: a live chat whose file a peer advanced while it was idle adopts it;
 * - chat mode: a live chat whose file a peer DELETED (real, previously-saved chat) is
 *   abandoned so our autosave can't resurrect it.
 * A busy chat (running, or waiting on the user) is never touched
 * (last-write-wins). Must run after the IpcServer has started.
 */
export function setupCrossProcessSessionWatch(ctx: GuiRuntimeContext, sessionsDir: string): void {
  const adoptsPeerWrites = ctx.isChatMode;
  let watchDebounce: ReturnType<typeof setTimeout> | null = null;
  // Our own record edits (rename, filing) advance `updatedAt` like a peer's
  // write would; a chat that was in sync stays in sync through them.
  registerHardShutdownHook(
    onSessionRecordUpdated(({ id, previousUpdatedAt, updatedAt }) => {
      const scope = ctx.sessionHost.get(id);
      if (scope && scope.syncedUpdatedAt === previousUpdatedAt) scope.syncedUpdatedAt = updatedAt;
    })
  );
  const onStoreChange = () => {
    if (watchDebounce) clearTimeout(watchDebounce);
    watchDebounce = setTimeout(() => {
      ctx.ipcServer.broadcastSessionListUpdated();
      // Live chats adopt peer writes in chat mode only: a code runtime owns its workspace's chats.
      if (!adoptsPeerWrites) return;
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

function syncScopeFromDisk(ctx: GuiRuntimeContext, scope: SessionScope): void {
  // No file by design — not a peer delete, and no peer can advance it.
  if (scope.incognito) return;
  const focused = scope.sessionId === ctx.sessionId;
  // Only a chat this process saved or loaded can have been deleted by a peer:
  // a new chat has no row until its debounced first autosave, and a run that
  // finishes before it must not read as a peer delete.
  const persisted = scope.syncedUpdatedAt > 0;
  const storedAt = sessionStoredUpdatedAt(scope.sessionId);
  if (persisted && storedAt === null) {
    // A peer deleted it: drop the live chat without saving it back.
    const projectRoot = chatProjectRootFor(ctx, scope);
    ctx.sessionHost.dispose(scope.sessionId, { save: false });
    if (focused) refocusAfterRemoval(ctx, scope.sessionId, projectRoot);
    ctx.ipcServer.broadcastState();
    return;
  }
  // Self-write guard: skip our own save (updatedAt not newer than ours) before
  // reading the transcript.
  if (storedAt === null || storedAt <= scope.syncedUpdatedAt) return;
  const disk = loadSessionMigrating(ctx, scope.sessionId);
  if (!disk || (disk.updatedAt ?? 0) <= scope.syncedUpdatedAt) return;
  // A peer advanced this chat while it was idle — adopt it.
  scope.syncedUpdatedAt = disk.updatedAt ?? 0;
  const restored = restoreSessionMessages(disk.messages, `synced-${scope.sessionId}`);
  scope.store.resetMessageCounter(restored.reduce((mx, m) => Math.max(mx, m.order), 0));
  // A peer may also have changed this chat's pick (model + provider) — unless
  // ours is not saved yet: the user's latest choice outlives the peer's write.
  const keepPick = scope.dirty;
  const pick = keepPick
    ? mainPickOf(ctx, scope.store)
    : adoptPeerMainModelPick(mainPickOf(ctx, scope.store), disk);
  scope.store.setState((prev) => ({
    ...prev,
    messages: restored,
    activeModel: pick.model,
    activeProvider: pick.provider
  }));
  // The state now mirrors the disk, except for a pick we kept.
  scope.dirty = keepPick;
  scope.controller.restoreHistory(
    toProviderHistoryMessages(
      { ...scope.store.getState(), messages: restored },
      Number.MAX_SAFE_INTEGER
    )
  );
  hydrateContextEpochFromSession(scope.controller, disk);
  restoreWorkingFolderFromSession(ctx, scope, disk);
  restoreSessionPinsFromRecord(ctx, scope, disk);
  if (focused) ctx.ipcServer.broadcastState();
}

// ── Peer writes into a live chat ───────────────────────────────────────────
// Another process (a phone's runtime, `mokun exec --continue`) can write a chat
// that is live here. An idle chat takes over what the peer stored; a turn starts
// only from the stored state, and never while a peer runs one in the same chat.
import {
  adoptPeerMainModelPick,
  mainPickOf,
  markScopeSynced,
  peerAdvanced,
  restoreSessionMessages,
  restoreTodosFromSession,
  sessionStoredRevision,
  toProviderHistoryMessages,
  type SessionData,
  type StoreMessage
} from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import { peerRunsChat } from "./session-crash-marker.js";
import { refocusAfterRemoval } from "./session-lifecycle.js";
import {
  hydrateContextEpochFromSession,
  loadSessionMigrating,
  restoreWorkingFolderFromSession
} from "./session-persist.js";
import { restoreSessionPinsFromRecord } from "./session-pins-wiring.js";
import { isScopeBusy, type SessionScope } from "./session-scope.js";
import { chatProjectRootFor } from "./session-worktree-wiring.js";

/** Bring an idle live chat in step with the store: a peer deleted it, or advanced it. */
export function syncScopeFromDisk(ctx: GuiRuntimeContext, scope: SessionScope): void {
  // No file by design — not a peer delete, and no peer can advance it.
  if (scope.incognito) return;
  // Only a chat this process saved or loaded can have been deleted by a peer:
  // a new chat has no row until its debounced first autosave, and a run that
  // finishes before it must not read as a peer delete.
  if (scope.syncedRevision !== null && sessionStoredRevision(scope.sessionId) === null) {
    dropDeletedScope(ctx, scope);
    return;
  }
  adoptPeerWrites(ctx, scope);
}

/**
 * Before a turn starts: take over what a peer stored since the last watch tick. False while a
 * peer is running a turn in this chat — two writers would each save over the other's messages.
 */
export function claimScopeForRun(ctx: GuiRuntimeContext, scope: SessionScope): boolean {
  if (scope.incognito || isScopeBusy(scope)) return true;
  if (peerRunsChat(ctx, scope)) return false;
  adoptPeerWrites(ctx, scope);
  return true;
}

/** A peer deleted the chat: drop the live one without saving it back. */
function dropDeletedScope(ctx: GuiRuntimeContext, scope: SessionScope): void {
  const focused = scope.sessionId === ctx.sessionId;
  const projectRoot = chatProjectRootFor(ctx, scope);
  ctx.sessionHost.dispose(scope.sessionId, { save: false });
  if (focused) refocusAfterRemoval(ctx, scope.sessionId, projectRoot);
  ctx.ipcServer.broadcastState();
}

function adoptPeerWrites(ctx: GuiRuntimeContext, scope: SessionScope): void {
  if (!peerAdvanced(scope)) return;
  // Read before the record: a write in between is adopted next time, never missed.
  const revision = sessionStoredRevision(scope.sessionId);
  const disk = loadSessionMigrating(ctx, scope.sessionId);
  if (!disk) return;
  const restored = restoreSessionMessages(disk.messages);
  // A peer may also have changed this chat's pick (model + provider) — unless
  // ours is not saved yet: the user's latest choice outlives the peer's write.
  const keepPick = scope.dirty;
  const pick = keepPick
    ? mainPickOf(ctx, scope.store)
    : adoptPeerMainModelPick(mainPickOf(ctx, scope.store), disk);
  scope.store.setState((prev) => ({
    ...prev,
    activeModel: pick.model,
    activeProvider: pick.provider
  }));
  // A title or a pin moves the revision too; the same transcript keeps its rows and history,
  // and so does one with rows of its own that wait for the next autosave.
  if (
    !sameTranscript(scope.store.getState().messages, restored) &&
    !onlyLiveAdvanced(scope, restored)
  ) {
    adoptTranscript(scope, disk, restored);
  }
  markScopeSynced(scope, revision);
  // The state now mirrors the disk, except for a pick we kept.
  scope.dirty = keepPick;
  restoreWorkingFolderFromSession(ctx, scope, disk);
  restoreSessionPinsFromRecord(ctx, scope, disk);
  // Another view than the focus may show this chat.
  ctx.ipcServer.broadcastState();
}

function sameTranscript(live: StoreMessage[], stored: StoreMessage[]): boolean {
  return live.length === stored.length && JSON.stringify(live) === JSON.stringify(stored);
}

/**
 * This chat changed since it was last in step and the peer stored no message of
 * its own: the stored transcript is merely older, and taking it over would drop
 * the answer that just ended or bring rewound rows back.
 */
function onlyLiveAdvanced(
  scope: Pick<SessionScope, "store" | "syncedMessages">,
  stored: StoreMessage[]
): boolean {
  const { messages } = scope.store.getState();
  if (scope.syncedMessages === messages) return false;
  const known = new Set([...(scope.syncedMessages ?? []), ...messages].map((row) => row.id));
  return stored.every((row) => known.has(row.id));
}

function adoptTranscript(scope: SessionScope, disk: SessionData, restored: StoreMessage[]): void {
  scope.store.resetMessageCounter(restored.reduce((mx, m) => Math.max(mx, m.order), 0));
  scope.store.setState((prev) => ({
    ...prev,
    messages: restored,
    todos: restoreTodosFromSession(disk, restored),
    activeTodoObligationEpochId: disk.activeTodoObligationEpochId ?? null
  }));
  scope.controller.restoreHistory(
    toProviderHistoryMessages(scope.store.getState(), Number.MAX_SAFE_INTEGER)
  );
  // restoreHistory resets the epoch controller; rehydrate after it.
  hydrateContextEpochFromSession(scope.controller, disk);
}

// ── Session persistence (per scope) ───────────────────────────────────────
// Load (with the lazy presentation migration), save, and the working-folder
// grant of ONE conversation. Every function takes the scope it acts on.
import { grantedFoldersChanged } from "./granted-folders.js";
import {
  loadSession,
  migrateTurnPresentations,
  saveSession,
  sessionStoredExists,
  sessionStoredUpdatedAt,
  sessionWorkingFolder,
  timeSessionOp,
  type AgentController,
  type SessionData,
  type StoreMessage
} from "@mokun/runtime";

import type { GuiRuntimeContext } from "./gui-runtime-context.js";
import type { SessionScope } from "./session-scope.js";
import { chatProjectRootFor, persistPendingWorktreeFields } from "./session-worktree-wiring.js";

/** Stored rows are serialized store messages; the session record types them by the fields every row has. */
function storeMessagesOf(rows: SessionData["messages"]): StoreMessage[] {
  return rows as StoreMessage[];
}

/**
 * Load a session and lazily backfill missing `turnPresentation` / tool
 * `presentation` fields, persisting only when this session was upgraded.
 * Does **not** rewrite every session on app launch — only the one being opened.
 */
export function loadSessionMigrating(
  ctx: Pick<GuiRuntimeContext, "settings" | "workspaceRoot">,
  id: string
): NonNullable<ReturnType<typeof loadSession>> | null {
  const session = timeSessionOp("load.read", () => loadSession(id), { sessionId: id });
  if (!session) return null;
  const result = migrateTurnPresentations(storeMessagesOf(session.messages));
  if (result.upgradedAssistants === 0 && result.upgradedTools === 0) {
    return session;
  }
  try {
    timeSessionOp(
      "load.migrateRewrite",
      () =>
        saveSession(
          id,
          {
            messages: result.messages,
            ...(session.todos ? { todos: session.todos } : {}),
            activeTodoObligationEpochId: session.activeTodoObligationEpochId ?? null,
            ...(typeof session.activeModel === "string" ? { activeModel: session.activeModel } : {})
          },
          ctx.settings,
          session.workspaceRoot ?? ctx.workspaceRoot
        ),
      { sessionId: id }
    );
  } catch (err) {
    console.error("[gui-server] turnPresentation migration save failed:", err);
    return { ...session, messages: result.messages };
  }
  // Re-read so callers see the post-save updatedAt (peer-sync baselines).
  return (
    loadSession(id) ?? {
      ...session,
      messages: result.messages
    }
  );
}

/** Restore Context Epoch after restoreHistory / cold boot when session JSON has one. */
export function hydrateContextEpochFromSession(
  controller: AgentController,
  session: { contextEpoch?: unknown } | null | undefined
): void {
  if (!session?.contextEpoch) return;
  controller.hydrateContextEpoch(session.contextEpoch);
}

/**
 * Persist one conversation (never an incognito one). Without a user message nothing is saved:
 * the chat is new, or its record could not be read and must not be written over. `emptied`
 * says the user took the messages of a stored chat back.
 */
export function saveSessionScope(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  options: { emptied?: boolean } = {}
): void {
  if (scope.incognito || scope.disposed) return;
  const state = scope.store.getState();
  // Persist as soon as there's a user message — even mid-generation, before
  // the assistant replies — so a chat started on the phone appears in the
  // list and survives going back. Truly empty chats (no user turn) are skipped.
  const saves =
    state.messages.some((m) => m.role === "user") ||
    (options.emptied === true && sessionStoredExists(scope.sessionId));
  if (!saves) return;
  try {
    const worktreeFields = persistPendingWorktreeFields(ctx, scope.sessionId);
    saveSession(
      scope.sessionId,
      {
        messages: state.messages,
        todos: state.todos,
        activeTodoObligationEpochId: state.activeTodoObligationEpochId,
        contextEpoch: scope.controller.getPersistedContextEpoch(),
        workingFolder: scope.workingFolder,
        chatMcpServers: scope.pins.chatMcpServers ?? [],
        activeModel: state.activeModel,
        activeProvider: state.activeProvider,
        chatThinkingMode: state.chatThinkingMode ?? null,
        ...(worktreeFields
          ? {
              repoRoot: worktreeFields.repoRoot ?? null,
              worktreePath: worktreeFields.worktreePath ?? null,
              gitBranch: worktreeFields.gitBranch ?? null
            }
          : {})
      },
      ctx.settings,
      // Attribute the session to its own workspace, not the process one: the
      // chat runtime runs in the generic Chat Workspace, and this keeps a
      // project chat in its project instead of yanking it into "Mokun Chat"
      // on every autosave; new chats stamp their create target.
      chatProjectRootFor(ctx, scope)
    );
    // Record our own write so the disk watcher doesn't reload it as if a peer
    // process had changed this session.
    scope.syncedUpdatedAt = sessionStoredUpdatedAt(scope.sessionId) ?? Date.now();
    scope.dirty = false;
    // The list's change signal in both modes — code mode has no dir watcher,
    // and chat mode's watcher only echoes the write 400 ms later. Without a
    // flush in the list path this is how a first save reaches the sidebar.
    ctx.ipcServer.broadcastSessionListUpdated();
    if (worktreeFields) ctx.pendingWorktreeBySession.delete(scope.sessionId);
  } catch (err) {
    console.error("[gui-server] session save failed:", err);
  }
}

/** A conversation's working folder: its record's grant, else the one an unsaved chat had. */
export function resolveWorkingFolder(
  ctx: GuiRuntimeContext,
  sessionId: string,
  session: { workingFolder?: string; grants?: unknown } | null | undefined
): string | null {
  if (session) return sessionWorkingFolder(session) ?? null;
  return ctx.unsavedSessions.peek(sessionId)?.workingFolder ?? null;
}

/** Re-adopt a LIVE conversation's folder from its record (peer write). */
export function restoreWorkingFolderFromSession(
  ctx: GuiRuntimeContext,
  scope: Pick<SessionScope, "sessionId" | "workingFolder">,
  session: { workingFolder?: string; grants?: unknown } | null | undefined
): void {
  const folder = resolveWorkingFolder(ctx, scope.sessionId, session);
  const changed = folder !== scope.workingFolder;
  scope.workingFolder = folder;
  // A different folder is a different source set: watch it and index it now.
  if (changed) grantedFoldersChanged(ctx);
}

/**
 * Set or clear a conversation's working folder. Empty chats have no session
 * file yet — the grant lives on the scope (and in the unsaved-chat stash once
 * it is disposed) until the first user message.
 */
export function applyChatWorkingFolder(
  ctx: GuiRuntimeContext,
  scope: SessionScope,
  folder: string | null
): void {
  const changed = folder !== scope.workingFolder;
  scope.workingFolder = folder;
  // Indexing starts right after attach — not at the next reconcile.
  if (changed) grantedFoldersChanged(ctx);
  const existing = loadSession(scope.sessionId);
  if (!existing) return;
  try {
    saveSession(
      scope.sessionId,
      {
        messages: existing.messages,
        ...(existing.todos ? { todos: existing.todos } : {}),
        activeTodoObligationEpochId: existing.activeTodoObligationEpochId ?? null,
        ...(existing.contextEpoch ? { contextEpoch: existing.contextEpoch } : {}),
        workingFolder: folder,
        ...(typeof existing.activeModel === "string" ? { activeModel: existing.activeModel } : {})
      },
      ctx.settings,
      chatProjectRootFor(ctx, scope)
    );
    scope.syncedUpdatedAt = sessionStoredUpdatedAt(scope.sessionId) ?? Date.now();
  } catch (err) {
    console.error("[gui-server] working folder persist failed:", err);
  }
}

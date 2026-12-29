// ── Session persistence (per scope) ───────────────────────────────────────
// Load (with the lazy presentation migration), save, and the working-folder
// grant of ONE conversation. Every function takes the scope it acts on.
import type { AgentController } from "./agent-controller.js";
import { migrateTurnPresentations } from "../presentation/turn-presentation-migrate.js";
import type { AgentStore } from "../store/agent-store.js";
import type { StoreMessage } from "../../contracts/store-message.js";
import type { AppSettings } from "../../settings/app-settings.js";
import { timeSessionOp } from "../../utils/session-timing.js";
import { chatProjectRootFor } from "../session/project-context.js";
import type { SessionComposerPins } from "../../sessions/session-pins.js";
import type { SessionData } from "../../sessions/session-data.js";
import { sessionWorkingFolder } from "../../sessions/session-grants.js";
import { withRestoredIds } from "../../sessions/session-restore.js";
import {
  loadSession,
  saveSession,
  sessionStoredExists,
  sessionStoredRevision
} from "../../sessions/session-store.js";

/** What persistence reads and marks on a live conversation. */
export interface PersistedScope {
  readonly sessionId: string;
  readonly incognito?: boolean;
  disposed?: boolean;
  readonly store: AgentStore;
  readonly controller: Pick<AgentController, "getPersistedContextEpoch">;
  readonly pins: SessionComposerPins;
  readonly workspaceOverride: string | null;
  workingFolder: string | null;
  /** The stored revision this process last loaded, adopted or wrote; null = never on disk for it. */
  syncedRevision: string | null;
  /** The transcript as of `syncedRevision`: still the store's own array = nothing here to save. */
  syncedMessages: StoreMessage[] | null;
  dirty: boolean;
}

/** What persistence asks of the process that holds the live chats. */
export interface SessionPersistHost {
  settings: AppSettings;
  workspaceRoot: string;
  /** Worktree binds awaiting a chat's first save. */
  pendingWorktreeBySession: Map<
    string,
    { repoRoot: string; worktreePath: string; gitBranch: string }
  >;
  /** Folder of chats disposed before their first message. */
  unsavedSessions: { peek(sessionId: string): { workingFolder?: string | null } | undefined };
  ipcServer: { broadcastSessionListUpdated(): void };
  /** One prompt from a script: its approval mode is the run's, never the chat's. */
  headlessRun?: unknown;
  /** The set of folders granted to live chats changed. */
  foldersChanged(): void;
}

function pendingWorktreeFields(
  ctx: Pick<SessionPersistHost, "pendingWorktreeBySession">,
  sessionId: string
): Pick<SessionData, "repoRoot" | "worktreePath" | "gitBranch"> | undefined {
  const pending = ctx.pendingWorktreeBySession.get(sessionId);
  if (!pending) return undefined;
  return {
    repoRoot: pending.repoRoot,
    worktreePath: pending.worktreePath,
    gitBranch: pending.gitBranch
  };
}

/** Stored rows are serialized store messages; the session record types them by the fields every row has. */
function storeMessagesOf(rows: SessionData["messages"]): StoreMessage[] {
  return rows as StoreMessage[];
}

/**
 * Load a session and lazily backfill missing `turnPresentation` / tool
 * `presentation` fields, persisting only when a message changed.
 * Does **not** rewrite every session on app launch — only the one being opened.
 */
export function loadSessionMigrating(
  ctx: Pick<SessionPersistHost, "settings" | "workspaceRoot">,
  id: string
): NonNullable<ReturnType<typeof loadSession>> | null {
  const session = timeSessionOp("load.read", () => loadSession(id), { sessionId: id });
  if (!session) return null;
  // Rows stored without an id are named before the migration derives turn ids from them.
  const named = withRestoredIds(session.messages);
  const result = migrateTurnPresentations(storeMessagesOf(named));
  if (!result.changed)
    return named === session.messages ? session : { ...session, messages: named };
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

/** Another process wrote this chat since it was last in step here. */
export function peerAdvanced(scope: Pick<PersistedScope, "sessionId" | "syncedRevision">): boolean {
  const stored = sessionStoredRevision(scope.sessionId);
  return stored !== null && stored !== scope.syncedRevision;
}

/** The store and the stored record say the same from here on. */
export function markScopeSynced(
  scope: Pick<PersistedScope, "sessionId" | "store" | "syncedRevision" | "syncedMessages">,
  revision: string | null = sessionStoredRevision(scope.sessionId)
): void {
  scope.syncedRevision = revision;
  scope.syncedMessages = scope.store.getState().messages;
}

/**
 * A write to the record beside the transcript (pins, folder). It is this process's own, so a
 * chat that was in step stays in step; one a peer advanced still has that to adopt.
 */
export function writeScopeRecord(
  scope: Pick<PersistedScope, "sessionId" | "syncedRevision">,
  write: () => void
): void {
  const wasInStep = !peerAdvanced(scope);
  write();
  if (wasInStep) scope.syncedRevision = sessionStoredRevision(scope.sessionId);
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
  ctx: SessionPersistHost,
  scope: PersistedScope,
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
  // A peer wrote turns this chat has not taken over yet, and it has none of its own: saving
  // would put the older transcript over them.
  if (scope.syncedMessages === state.messages && peerAdvanced(scope)) return;
  try {
    const worktreeFields = pendingWorktreeFields(ctx, scope.sessionId);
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
        ...(ctx.headlessRun ? {} : { approvalMode: state.approvalMode ?? null }),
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
    markScopeSynced(scope);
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
  ctx: SessionPersistHost,
  sessionId: string,
  session: { workingFolder?: string; grants?: unknown } | null | undefined
): string | null {
  if (session) return sessionWorkingFolder(session) ?? null;
  return ctx.unsavedSessions.peek(sessionId)?.workingFolder ?? null;
}

/** Re-adopt a LIVE conversation's folder from its record (peer write). */
export function restoreWorkingFolderFromSession(
  ctx: SessionPersistHost,
  scope: Pick<PersistedScope, "sessionId" | "workingFolder">,
  session: { workingFolder?: string; grants?: unknown } | null | undefined
): void {
  const folder = resolveWorkingFolder(ctx, scope.sessionId, session);
  const changed = folder !== scope.workingFolder;
  scope.workingFolder = folder;
  // A different folder is a different source set: watch it and index it now.
  if (changed) ctx.foldersChanged();
}

/**
 * Set or clear a conversation's working folder. Empty chats have no session
 * file yet — the grant lives on the scope (and in the unsaved-chat stash once
 * it is disposed) until the first user message.
 */
export function applyChatWorkingFolder(
  ctx: SessionPersistHost,
  scope: PersistedScope,
  folder: string | null
): void {
  const changed = folder !== scope.workingFolder;
  scope.workingFolder = folder;
  // Indexing starts right after attach — not at the next reconcile.
  if (changed) ctx.foldersChanged();
  const existing = loadSession(scope.sessionId);
  if (!existing) return;
  try {
    writeScopeRecord(scope, () =>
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
      )
    );
  } catch (err) {
    console.error("[gui-server] working folder persist failed:", err);
  }
}
